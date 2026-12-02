// FieldWorkComponent: inspection records, immutable revisions, idempotent submissions, signed snapshots.
export interface FindingContent { notes: string; findings: Record<string, string> }

export interface InspectionRecord {
  id: string; projectId: string; engineerId: string; site: string; guidanceVersionId: string;
  status: 'open' | 'conflict'; createdAt: string;
}
export interface Revision {
  id: string; recordId: string; revisionNo: number; baseRevisionNo: number; content: FindingContent;
  contentHash: string; authorId: string; createdAt: string; flags: string[]; mergedFrom: number[];
}
export interface Submission { clientKey: string; recordId: string; revisionId: string; contentHash: string; receivedAt: string; receipt: string }
export interface SignedSnapshot { id: string; recordId: string; revisionNo: number; signatory: string; contentHash: string; signedAt: string }
/** ConsolidatedRecord: a derived view (decision D16), never stored. */
export interface ConsolidatedRecord { recordId: string; basedOnRevision: number; content: FindingContent | null; unresolvedConflicts: number[] }
