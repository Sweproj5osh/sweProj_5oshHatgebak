import type { PersonId } from '../../shared/identifiers';

/** Where a complaint or a driver's report stands: filed, given to someone to look into, then decided once (task D13). */
export type ComplaintState = 'filed' | 'assigned' | 'upheld' | 'dismissed';

/** Who decides a case: a member of the case's district, or the Chair. */
export type HandlingLevel = 'member' | 'chair';

export type ComplaintDecision = 'upheld' | 'dismissed';

/** What the complaints desk adds to a case as it is handled; every time is the server clock's (Rule I). */
export interface CaseHandling {
  readonly state: ComplaintState;
  /** Absent on a driver's report until it is escalated: the district's member decides it, or the Chair when it has no district. */
  readonly handledBy?: HandlingLevel;
  readonly assignedTo?: PersonId;
  readonly assignedBy?: PersonId;
  readonly assignedAt?: string;
  readonly escalatedBy?: PersonId;
  readonly escalationReason?: string;
  readonly escalatedAt?: string;
  readonly decidedBy?: PersonId;
  readonly decisionReason?: string;
  readonly decidedAt?: string;
}
