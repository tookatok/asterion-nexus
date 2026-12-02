# Asterion Nexus – CW2 implementation (CP70055E Mobile Web Component Development)

Mobile-first web app implementing the Type Model of CW1 as five server-side components
(Identity, Knowledge, Specialist, FieldWork, Audit) behind a REST API, with an installable PWA client
(offline queue, service worker). Zero npm dependencies: Node >= 22.18 (native TypeScript, `node:sqlite`, `node:http`, `node:test`).

## Run
    npm start            # http://localhost:3000  (PORT, NEXUS_DB, NEXUS_SEED env vars)
    npm test             # 28 tests

Sign in by choosing a demo user (no passwords: HR/SSO is simulated, see CW1 D18).

## Layout
- `src/components/<name>/{contract,service,routes}.ts` – provided interface, logic, REST routes
- `src/shared` – kernel (errors, ids, hashing, SQLite helpers) and HTTP layer
- `src/server` – composition root, seed data, entry point
- `ui/` – client (vanilla JS, no innerHTML), `tests/`, `docs/` (API, screenshots)

## Deploy
`render.yaml` (Render blueprint, Docker) or `docker build -t nexus . && docker run -p 3000:3000 nexus`.
Free-tier storage is ephemeral; data is re-seeded on start.

## Known limitations
TypeScript is executed by type stripping and not type-checked; sign-in is simulated; Docker image not built in the authoring environment.
