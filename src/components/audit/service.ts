import type { Db } from '../../shared/kernel.ts';
import { clock, newId } from '../../shared/kernel.ts';
import type { AuditApi, AuditEntry } from './contract.ts';

export const auditSchema = `
CREATE TABLE IF NOT EXISTS audit_entry (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}');
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_entry
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_entry
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;`;

export class AuditService implements AuditApi {
  db: Db;
  constructor(db: Db) {
    this.db = db;
    db.exec(auditSchema);
  }
  record(e: { actorId: string; action: string; entityType: string; entityId: string; details?: unknown }): void {
    this.db.prepare('INSERT INTO audit_entry (id, at, actor_id, action, entity_type, entity_id, details) VALUES (?,?,?,?,?,?,?)')
      .run(newId('aud'), clock.iso(), e.actorId, e.action, e.entityType, e.entityId, JSON.stringify(e.details ?? {}));
  }
  list(f: { entityType?: string; entityId?: string; limit?: number }): AuditEntry[] {
    const rows = this.db.prepare(
      `SELECT id, at, actor_id AS actorId, action, entity_type AS entityType, entity_id AS entityId, details
       FROM audit_entry WHERE (?1 IS NULL OR entity_type = ?1) AND (?2 IS NULL OR entity_id = ?2)
       ORDER BY at DESC, rowid DESC LIMIT ?3`).all(f.entityType ?? null, f.entityId ?? null, Math.min(f.limit ?? 100, 500));
    return rows as unknown as AuditEntry[];
  }
}
