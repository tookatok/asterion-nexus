// InsightComponent: read models that combine knowledge and specialist data (UC01, UC02, UC03).
// It owns no tables and uses only the provided interfaces of the other components.
export interface LocateResult {
  query: string;
  results: { procedureId: string; title: string; versionId: string; versionNo: number; kind: string; contentHash: string; inspectOnly: boolean }[];
  hiddenCount: number;
}
export interface Metrics {
  asOf: string;
  reuse: { definition: string; procedures: number; publishedVersions: number; adoptions: number; adoptionsPerPublishedVersion: number };
  allocation: { definition: string; assignments: number; confirmed: number; averageConfirmedHours: number | null;
    byOffice: { office: string; assignments: number | null; restricted: boolean }[] };
  notImplemented: string[];
}
export interface EvidenceReport {
  projectId: string; projectName: string; generatedAt: string; readOnly: boolean;
  procedures: { title: string; versionNo: number; contentHash: string; status: string; adoptedAt: string; approvals: number; validApprovals: number }[];
  exceptions: { versionId: string; issuedBy: string; reason: string; issuedAt: string; expiresAt: string }[];
  assignments: { id: string; specialist: string; status: string; startAt: string; endAt: string; clientAccepted: boolean; acceptedBy: string; reservedSlots: number; certificate: string }[];
  gaps: string[];
}
