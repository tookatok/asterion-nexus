# Asterion Nexus REST API

Base path `/api`. JSON in/out. Demo sign-in: send `X-User-Id: <person id>` (list via `GET /api/users`). Errors: `{"error":{"code","message","details"}}`.

| Method | Path | Component | Purpose |
|---|---|---|---|
| GET | /api/health | – | Liveness (public) |
| GET | /api/users | Identity | People for demo sign-in (public) |
| GET | /api/me | Identity | Current person |
| GET | /api/organisations | Identity | Organisations |
| GET | /api/projects, /api/projects/:id | Identity | Projects visible to actor / one project |
| GET | /api/search?q= | Insight | Locate published procedures; access decision per result (UC01, UC16) |
| GET | /api/metrics | Insight | Reuse and allocation metrics, director only (UC02) |
| GET | /api/projects/:id/evidence | Insight | Evidence trail of a project with gaps (UC03) |
| GET | /api/actors | Identity | Actor catalogue and simulated external systems (public) |
| GET/POST | /api/procedures | Knowledge | List / create procedure |
| GET | /api/procedures/:id | Knowledge | Procedure with versions |
| POST | /api/procedures/:id/versions | Knowledge | New version (canonical or variant) |
| GET | /api/versions/:id | Knowledge | Version with sections, approvals |
| PUT | /api/versions/:id/sections | Knowledge | Edit sections (draft only) |
| POST | /api/versions/:id/submit | Knowledge | Submit for review |
| POST | /api/versions/:id/approvals | Knowledge | Approve/reject (two independent, authors barred) |
| POST | /api/versions/:id/publish | Knowledge | Publish approved version |
| POST | /api/versions/:id/exceptions | Knowledge | Temporary exception, max 7 days |
| GET/POST | /api/projects/:id/adoptions | Knowledge | Project adopts a published version |
| GET | /api/specialists | Specialist | Search by skill, certification, years, time window |
| GET | /api/specialists/:id | Specialist | Profile |
| POST | /api/specialists/:id/certifications | Specialist | Add certification |
| GET/POST | /api/assignments | Specialist | List / propose assignment |
| GET | /api/assignments/:id | Specialist | One assignment |
| POST | /api/assignments/:id/acceptance | Specialist | Client accepts/declines |
| POST | /api/assignments/:id/confirm | Specialist | Atomic slot reservation + confirm (409 SLOT_TAKEN) |
| POST | /api/assignments/:id/extend, /replace, /cancel | Specialist | Lifecycle changes |
| POST | /api/assignments/:id/permissions, /acknowledge | Specialist | Access permissions, specialist acknowledgement |
| GET/POST | /api/inspections | FieldWork | List / create record |
| GET | /api/inspections/:id | FieldWork | Record, revisions, consolidated view |
| POST | /api/inspections/:id/submissions | FieldWork | Idempotent upload by `clientKey` |
| POST | /api/inspections/:id/sign | FieldWork | Signed snapshot |
| POST | /api/inspections/:id/resolve | FieldWork | Resolve concurrent revision conflict |
| GET | /api/audit | Audit | Append-only audit trail |
