// KnowledgeComponent: procedures, immutable versions, review, publication, exceptions and adoption.
export type VersionStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'superseded';
export type VersionKind = 'canonical' | 'variant';

export interface Procedure { id: string; title: string; ownerOrganisationId: string; createdAt: string }
export interface ProcedureVersion {
  id: string; procedureId: string; versionNo: number; kind: VersionKind; equipmentScope: string;
  status: VersionStatus; contentHash: string; createdBy: string; createdAt: string;
  submittedAt: string | null; publishedAt: string | null; baseVersionId: string | null;
}
export interface Section {
  id: string; versionId: string; position: number; heading: string; body: string;
  ownerOrganisationId: string; authorId: string;
}
export interface Approval {
  id: string; versionId: string; reviewerId: string; contentHash: string;
  decision: 'approved' | 'rejected'; reason: string; createdAt: string;
}
export interface TemporaryException {
  id: string; versionId: string; projectId: string; issuedBy: string; reason: string;
  issuedAt: string; expiresAt: string;
}
export interface Adoption { id: string; projectId: string; versionId: string; adoptedBy: string; adoptedAt: string }

export interface SectionInput { heading: string; body: string; ownerOrganisationId?: string }

/** Read-only summary offered to other components (for example field work). */
export interface VersionSummary {
  id: string; procedureId: string; versionNo: number; status: VersionStatus; contentHash: string;
  publishedAt: string | null;
}
export interface PublishedHit {
  procedureId: string; title: string; versionId: string; versionNo: number; kind: VersionKind; contentHash: string;
  publishedAt: string | null; adoptedByProjects: string[]; sectionOwners: string[];
}
export interface KnowledgeApi {
  searchPublished(q: string): PublishedHit[];
  reuseCounts(): { procedures: number; publishedVersions: number; adoptions: number; adoptingProjects: number };
  evidenceFor(projectId: string): {
    adoptions: { versionId: string; title: string; versionNo: number; contentHash: string; status: VersionStatus; adoptedAt: string;
      approvals: { reviewerId: string; decision: string; hashMatches: boolean; at: string }[] }[];
    exceptions: { versionId: string; issuedBy: string; reason: string; issuedAt: string; expiresAt: string }[];
  };
  getVersionSummary(versionId: string): VersionSummary | undefined;
  latestPublished(procedureId: string, kind?: VersionKind): VersionSummary | undefined;
}
