# Asterion Nexus – CW2 implementation (CP70055E Mobile Web Component Development)

A mobile-first web application for Asterion Global. It has two projects, as in the module's client–server tutorial:

| Folder | Technology | Role |
|---|---|---|
| `nexus-backend/` | Node.js, Express, cors, SQLite (`node:sqlite`) | REST API; the type model of Coursework 1 as six server-side components (Identity, Knowledge, Specialist, FieldWork, Audit, Insight) |
| `nexus-frontend/` | React 19, React Router, Vite, CSS, `fetch` | Installable mobile client with an offline queue and a service worker |

## Run in development (two terminals)

    cd nexus-backend && npm install && npm start      # http://localhost:8080  (PORT, NEXUS_DB, NEXUS_SEED)
    cd nexus-frontend && npm install && npm run dev   # http://localhost:3000  (forwards /api to port 8080)

Sign in by choosing a demo user (no passwords; the HR system is simulated, see decision D18 of Coursework 1).

## Tests

    cd nexus-backend && npm test        # 35 automated tests (node:test)

`docs/postman/Nexus.postman_collection.json` holds the same REST calls for Postman. Import it and set the variable `baseUrl`.

## Production (one container)

The Dockerfile builds the React client and lets Express serve it: `docker build -t nexus . && docker run -p 8080:8080 nexus`.
`render.yaml` is the Render blueprint. Free-tier storage is ephemeral, so demo data is created again at each start.

## Layout
- `nexus-backend/src/components/<name>/{contract,service,routes}.ts` – provided interface, logic, REST routes
- `nexus-backend/src/shared` – kernel (errors, ids, hashing, SQLite helpers) and the Express adapter (`http.ts`)
- `nexus-backend/src/server` – composition root, seed data, entry point
- `nexus-frontend/src` – `pages/` (one React component per screen), `api.js` (fetch client, offline queue), `auth.jsx`, `ui.jsx`
- `docs/` – API reference, ERD and SQL examples, Postman collection, screenshots

## Known limitations
TypeScript in the back end is executed by type stripping and not type-checked; sign-in is simulated; the Docker image was not built in the authoring environment.
