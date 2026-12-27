CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Reference data, written by scripts/load_data.py from the pipeline's exports ------------------
CREATE TABLE districts (
  id text PRIMARY KEY, name_en text NOT NULL, name_az text NOT NULL, stats jsonb NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX districts_geom ON districts USING gist (geom);

CREATE TABLE streets (
  id integer PRIMARY KEY, name text, name_en text, name_ru text, district text NOT NULL REFERENCES districts (id),
  class text NOT NULL, osm_way bigint NOT NULL, length_m real NOT NULL, speed smallint, speed_source text,
  score real, low real, high real, confidence real,
  road real, air real, walk real, green real, noise real, light real, heat real, clean real,
  canopy_pct real, surface_temp_c real, pm25 real, traffic real, noise_db real, slope_pct real, shade14_pct real,
  crossing_m integer, park_m integer, children real,
  geom geometry(LineString, 4326) NOT NULL
);
CREATE INDEX streets_geom ON streets USING gist (geom);
CREATE INDEX streets_district_score ON streets (district, score);
CREATE INDEX streets_name ON streets USING gin (name gin_trgm_ops);

CREATE TABLE schools (
  id text PRIMARY KEY, position integer NOT NULL UNIQUE, name text, number integer, district text NOT NULL REFERENCES districts (id),
  assessment jsonb NOT NULL, geom geometry(Point, 4326) NOT NULL
);
CREATE INDEX schools_geom ON schools USING gist (geom);
CREATE INDEX schools_name ON schools USING gin (name gin_trgm_ops);

CREATE TABLE green_spaces (id serial PRIMARY KEY, kind text NOT NULL, name text, hectares real, geom geometry(Geometry, 4326) NOT NULL);
CREATE INDEX green_spaces_geom ON green_spaces USING gist (geom);
CREATE TABLE crossings (osm_node bigint PRIMARY KEY, kind text, speed smallint, lanes smallint, concern smallint, geom geometry(Point, 4326) NOT NULL);
CREATE INDEX crossings_geom ON crossings USING gist (geom);

CREATE TABLE datasets (id text PRIMARY KEY, source text NOT NULL, licence text NOT NULL, data_date text NOT NULL, loaded_at timestamptz NOT NULL DEFAULT now());

-- Community reports ------------------------------------------------------------------------------
CREATE TYPE report_status AS ENUM ('reported', 'verifying', 'verified', 'referred', 'resolved');

CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status report_status NOT NULL DEFAULT 'reported',
  street text NOT NULL DEFAULT '',
  district text REFERENCES districts (id),
  photo text,
  confirmations integer NOT NULL DEFAULT 0,
  reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  geom geometry(Point, 4326) NOT NULL,
  -- "Referred to authorities" is a claim about the real world: it needs the reference of a real submission
  CONSTRAINT referred_needs_reference CHECK (status <> 'referred' OR length(trim(coalesce(reference, ''))) > 0)
);
CREATE INDEX reports_geom ON reports USING gist (geom);
CREATE INDEX reports_status ON reports (status, updated_at DESC);

CREATE TABLE report_events (
  id bigserial PRIMARY KEY, report_id uuid NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  status report_status NOT NULL, note text, actor text NOT NULL DEFAULT 'public', at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_events_report ON report_events (report_id, at);

-- Field audits -------------------------------------------------------------------------------------
CREATE TABLE audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team text NOT NULL CHECK (team ~ '^[A-Za-z0-9-]{2,20}$'),   -- a code, never a name
  audited_on date NOT NULL,
  hour smallint CHECK (hour BETWEEN 0 AND 23),
  school_id text REFERENCES schools (id),
  street_id integer REFERENCES streets (id),
  answers jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  geom geometry(Point, 4326) NOT NULL
);
CREATE INDEX audits_street ON audits (street_id);
CREATE INDEX audits_school ON audits (school_id);
