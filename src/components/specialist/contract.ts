// SpecialistComponent: specialists, certification, assignment, client acceptance and exclusive reservation.
export type AssignmentStatus = 'proposed' | 'accepted' | 'confirmed' | 'pending_approval' | 'cancelled';
export type PermissionsStatus = 'not_issued' | 'issued' | 'outstanding';

export interface Specialist { personId: string; skills: string[]; experienceYears: number }
export interface Certification { id: string; specialistId: string; name: string; validFrom: string; validTo: string }
export interface Assignment {
  id: string; projectId: string; specialistId: string; requestedBy: string; skill: string;
  requiredCertification: string; startAt: string; endAt: string; status: AssignmentStatus;
  permissionsStatus: PermissionsStatus; acknowledgedAt: string | null; createdAt: string;
}
export interface ClientAcceptance {
  id: string; assignmentId: string; specialistId: string; status: 'requested' | 'accepted' | 'declined' | 'void';
  decidedBy: string; decidedAt: string | null;
}
export interface Reservation { id: string; assignmentId: string; status: 'confirmed' | 'released'; createdAt: string; slots: number }
/** TimeSlot: one hour of one specialist; a slot can be claimed by at most one reservation (D10). */
export interface TimeSlot { specialistId: string; slotStart: string; reservationId: string }

export interface Eligibility { eligible: boolean; reasons: string[] }
export interface SearchCriteria { skill: string; requiredCertification?: string; minExperienceYears?: number; startAt: string; endAt: string }

/** Read-only interface offered to the insight component. */
export interface SpecialistApi {
  assignmentsFor(projectId: string): { id: string; specialistId: string; specialistName: string; status: AssignmentStatus; startAt: string; endAt: string;
    requiredCertification: string; accepted: boolean; acceptedBy: string; reservedSlots: number; permissionsStatus: PermissionsStatus;
    certificates: { name: string; validFrom: string; validTo: string }[] }[];
  allocations(): { specialistId: string; status: AssignmentStatus; hours: number }[];
}
