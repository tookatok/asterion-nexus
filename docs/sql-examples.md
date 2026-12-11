# SQL and the database design

The back end stores its data in SQLite (`node:sqlite`). The two ERD images are the entity relationship diagram drawn from the real schema: continuous lines are foreign keys that the database enforces inside one component; dashed red lines are references to another component by identifier only, which the architecture allows (assumption SA1) and the database does not check.

![ERD: Identity and Knowledge](erd-identity-knowledge.png)

![ERD: Specialist, FieldWork and Audit](erd-specialist-fieldwork-audit.png)

The examples below were run against a freshly seeded database. The output is shown as it was returned.

## SELECT: published procedure versions

```sql
SELECT p.title, v.version_no, v.kind, v.status FROM knowledge_procedure p JOIN knowledge_version v ON v.procedure_id = p.id WHERE v.status = ? ORDER BY p.title, v.version_no;
```

```
[
 {
  "title": "Pressure vessel inspection",
  "version_no": 1,
  "kind": "canonical",
  "status": "published"
 }
]
```

## SELECT across entities: who is a member of which project

```sql
SELECT pr.name AS project, pe.name AS person, m.project_role FROM identity_membership m JOIN identity_project pr ON pr.id = m.project_id JOIN identity_person pe ON pe.id = m.person_id ORDER BY pr.name, pe.name LIMIT 8;
```

```
[
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Aisha Rahman",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Ben Okafor",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Chloe Martin",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Dev Patel",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Farid Haddad",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Grace Liu",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Hiro Tanaka",
  "project_role": "team"
 },
 {
  "project": "Meridian Refinery Turnaround",
  "person": "Karim Said",
  "project_role": "team"
 }
]
```

## SELECT with aggregate: certificates per specialist

```sql
SELECT pe.name, COUNT(c.id) AS certificates, MAX(c.valid_to) AS latest_expiry FROM specialist_profile s JOIN identity_person pe ON pe.id = s.person_id LEFT JOIN specialist_certification c ON c.specialist_id = s.person_id GROUP BY pe.name ORDER BY pe.name;
```

```
[
 {
  "name": "Karim Said",
  "certificates": 1,
  "latest_expiry": "2026-12-31T00:05:06.934Z"
 },
 {
  "name": "Lena Berg",
  "certificates": 1,
  "latest_expiry": "2028-04-24T00:05:06.934Z"
 },
 {
  "name": "Mateo Ruiz",
  "certificates": 1,
  "latest_expiry": "2028-11-10T00:05:06.934Z"
 }
]
```

## INSERT: a new organisation

```sql
INSERT INTO identity_organisation (id, name, kind) VALUES ('org-demo-1', 'Demo Partner Ltd', 'partner');
```

Statement executed (no rows returned).

## UPDATE: rename it

```sql
UPDATE identity_organisation SET name = 'Demo Partner Limited' WHERE id = 'org-demo-1';
```

Statement executed (no rows returned).

## SELECT: check the change

```sql
SELECT id, name, kind FROM identity_organisation WHERE id = 'org-demo-1';
```

```
[
 {
  "id": "org-demo-1",
  "name": "Demo Partner Limited",
  "kind": "partner"
 }
]
```

## DELETE: remove it

```sql
DELETE FROM identity_organisation WHERE id = 'org-demo-1';
```

Statement executed (no rows returned).

## Rules enforced by the database

Updating the audit table is refused by a trigger (decision D4):

```
UPDATE audit_entry SET action = 'x';  ->  audit log is append-only
```

A section of a version that is no longer a draft cannot be deleted (decision D3):

```
DELETE FROM knowledge_section;  ->  sections of a submitted version are immutable
```
