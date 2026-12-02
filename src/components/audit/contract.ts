// AuditComponent: append-only log of every state change (decision D4).
export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}
export interface AuditApi {
  record(e: { actorId: string; action: string; entityType: string; entityId: string; details?: unknown }): void;
  list(filter: { entityType?: string; entityId?: string; limit?: number }): AuditEntry[];
}
