# Keys and settings

**The site needs no key.** Everything below is optional and switches on one feature each.

## Web (read when the site is built)

| Variable | What it does | Without it |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Address of the API, for example `https://api.example.org` | Reports and audits stay in the browser that made them, the assistant answers without a language model |
| `BASE_PATH` | Folder the site is served from, for example `/safesteps` | Served from the root |

## API (read when it starts)

| Variable | Secret | What it does | Where to get it |
|---|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL with PostGIS 3. **The only one the API must have** | Your database host. Supabase and Neon both offer PostGIS |
| `ALLOWED_ORIGINS` | no | Sites that may call the API, separated by commas | The address of your web app |
| `MODERATOR_KEYS` | yes | `name:key` pairs, 16 characters or more per key, for people who check reports | Make them up: `openssl rand -hex 24` |
| `SUPABASE_JWT_SECRET` | yes | Accept Supabase Auth users with the app role `moderator` instead of keys | Supabase, project settings, API |
| `ANTHROPIC_API_KEY` | yes | Lets Claude write the assistant's answers | [Claude Console](https://platform.claude.com/), costs by use |
| `ASSISTANT_DAILY_LIMIT` | no | Model calls per day for the whole site, 400 if not set | |
| `OPENAQ_API_KEY` | yes | Latest reading of the air monitor at `/live` | [OpenAQ](https://explore.openaq.org/), free |
| `PHOTO_DIR` | no | Where cleaned photos are kept | A disk that survives a restart |
| `TRUST_PROXY` | no | `true` behind a proxy that sets `X-Forwarded-For`, so that limits count real visitors | |

Never put a secret into a `NEXT_PUBLIC_` variable: those end up in the files that everybody downloads.

## Services without a key

Open-Meteo (today's weather, called from the visitor's browser) and the links to OpenStreetMap, Google Street
View and Mapillary. Google Maps Platform, Earth Engine, Mapbox and OpenWeather are not used; the reasons are in
[DATA_SOURCES.md](DATA_SOURCES.md).
