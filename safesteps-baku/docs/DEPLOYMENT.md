# Putting it online

## The site alone

```bash
cd web
npm ci
npm run build        # writes web/out, about 170 MB with all map data
npm start            # http://localhost:4173
```

`web/out` can go to any static host.

* **Vercel**: import the repository, set *Root Directory* to `safesteps-baku/web` and tick *Include files outside the root directory*
  (the build reads `../shared`). Framework: Next.js.
* **Netlify, Cloudflare Pages**: build command `npm run build`, output `out`. Cloudflare Pages takes files up to 25 MB; the largest here is 16 MB.
* **GitHub Pages**: build with `BASE_PATH=/<repository>/<folder>` and publish `web/out` with an empty `.nojekyll` file.

The host should answer byte ranges (`Accept-Ranges: bytes`). If it does not, the map still works but loads whole files.
Give `/data/` a cache time of a day or more.

## With the API

```bash
cp .env.example .env     # fill in what you need
docker compose up --build
```

This starts PostGIS, the API on port 8000 and the site on port 3000, and loads the reference tables.

Without Docker:

```bash
cd backend
uv sync
export DATABASE_URL=postgresql://user:password@host:5432/safesteps
uv run uvicorn app.main:app --port 8000      # creates the tables on the first start
uv run python scripts/load_data.py           # fills districts, schools and streets
```

Then build the site with `NEXT_PUBLIC_API_URL` set to the API's address. Any host that runs a container works
(Railway, Render, Fly.io, a small server). It used about 260 MB of memory in tests, photo models included. Give it 512 MB and a disk for `PHOTO_DIR`.

## After a data update

1. `cd pipeline && uv run python -m safesteps_pipeline`
2. Build and publish the site again.
3. `uv run python scripts/load_data.py` in `backend`. Reports and audits stay.

## Before you go public

* Agree who moderates, and how fast. Nothing appears on the map without them.
* Only mark a report as *referred* once it has really been sent. The form asks for the reference.
* Write a privacy notice for your country. The site stores no accounts and sets no cookies, but the API keeps reports and photos.
* Check the licences in [DATA_SOURCES.md](DATA_SOURCES.md): the credits on the map must stay visible.
