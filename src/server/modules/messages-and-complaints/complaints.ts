import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/clock';
import type { PersonId, PhotoId, Role, TicketId } from '../../shared/identifiers';
import { fail, succeed, type Result } from '../../shared/result';
import type { TableAccess } from '../../shared/unit-of-work';
import type { Authorization, SiteLocator } from '../identity-and-registry/accounts-and-access-control/index';
import type { CaseHandling, ComplaintDecision, ComplaintState, HandlingLevel } from './case-handling';
import { MAXIMUM_REPORT_TEXT_LENGTH, type MisconductReport } from './misconduct-reports';
import type { PhotoEvidence } from './photos';
import { knownFields, locate, scopeOf, type Place } from './places';
import { COMPLAINTS_TABLE, MISCONDUCT_REPORTS_TABLE } from './tables';

/**
 * Complaints (task D13). A staff member complains about someone below them in the hierarchy Chair > Member > Inspector >
 * Attendant, inside their own scope; the complaint goes to the level directly above the filer: an inspector's to the
 * member of the subject's district, a member's or the Chair's to the Chair. A driver's misconduct report (filed from the
 * ticket) is handled the same way by its district's member. The handler assigns the case to an inspector or a member to
 * look into, escalates it to the Chair, or decides it once, always with a reason. Nobody handles a case about themselves.
 */
export interface StaffComplaint extends CaseHandling {
  readonly complaintId: string;
  readonly filerRef: PersonId;
  readonly filerRole: Role;
  readonly aboutPersonId: PersonId;
  /** The subject's post when the complaint was filed, located: the case's place. */
  readonly siteId?: string;
  readonly zoneId?: string;
  readonly districtId?: string;
  readonly text: string;
  readonly photoId?: PhotoId;
  readonly filedAt: string;
  readonly handledBy: HandlingLevel;
}

/** One case as the inbox lists it: a staff complaint or a driver's report, handled the same way. */
export interface ComplaintCase extends CaseHandling, Place {
  readonly caseId: string;
  readonly kind: 'staff complaint' | 'driver report';
  readonly filerRef: PersonId;
  readonly aboutPersonId?: PersonId;
  readonly ticketId?: TicketId;
  readonly text: string;
  readonly photoId?: PhotoId;
  readonly filedAt: string;
  readonly handledBy: HandlingLevel;
}

export interface FileComplaint {
  readonly filerRef: PersonId;
  readonly aboutPersonId: PersonId;
  readonly text: string;
  readonly photoId?: PhotoId;
}

export type FileComplaintRefusal = 'text required' | 'unknown person' | 'only about staff' | 'cannot complain upward' | 'not allowed here' | 'unknown photo';

export type HandleComplaintRefusal =
  | 'unknown complaint'
  | 'not allowed here'
  | 'already decided'
  | 'reason required'
  | 'cannot assign this person'
  | 'decision must be upheld or dismissed';

/** Which cases an inbox lists: the ones still waiting for a decision, or the decided ones. */
export type InboxView = 'open' | 'decided';

export interface ComplaintDeskDependencies {
  /** Lino's scope ladder and posts: who works where, and who may act there. */
  readonly authorization: Pick<Authorization, 'may' | 'postOf'>;
  readonly places: Pick<SiteLocator, 'locateSite' | 'locateZone'>;
  readonly photos: Pick<PhotoEvidence, 'exists'>;
  readonly clock: Clock;
}

export const FILE_COMPLAINT_OPERATION = 'complaints.file';
export const COMPLAINTS_INBOX_OPERATION = 'complaints.inbox';
export const ASSIGN_COMPLAINT_OPERATION = 'complaints.assign';
export const ESCALATE_COMPLAINT_OPERATION = 'complaints.escalate';
export const DECIDE_COMPLAINT_OPERATION = 'complaints.decide';

const RANK: Readonly<Record<Role, number>> = { driver: 0, attendant: 1, inspector: 2, member: 3, chair: 4 };
const INVESTIGATOR_ROLES: readonly Role[] = ['inspector', 'member'];
const DECISIONS: readonly ComplaintDecision[] = ['upheld', 'dismissed'];
const OPEN_STATES: readonly ComplaintState[] = ['filed', 'assigned'];

type StoredCase =
  | { readonly table: typeof COMPLAINTS_TABLE; readonly record: StaffComplaint }
  | { readonly table: typeof MISCONDUCT_REPORTS_TABLE; readonly record: MisconductReport };

export class ComplaintDesk {
  constructor(private readonly dependencies: ComplaintDeskDependencies) {}

  async file(tables: TableAccess, request: FileComplaint): Promise<Result<StaffComplaint, FileComplaintRefusal>> {
    const text = request.text.trim();
    if (text === '' || text.length > MAXIMUM_REPORT_TEXT_LENGTH) {
      return fail('text required');
    }
    const { authorization } = this.dependencies;
    const [filer, subject] = await Promise.all([authorization.postOf(request.filerRef), authorization.postOf(request.aboutPersonId)]);
    if (subject === undefined) {
      return fail('unknown person');
    }
    if (subject.role === 'driver') {
      return fail('only about staff');
    }
    if (filer === undefined || RANK[subject.role] >= RANK[filer.role]) {
      return fail('cannot complain upward');
    }
    if (!(await authorization.may(request.filerRef, FILE_COMPLAINT_OPERATION, subject.place))) {
      return fail('not allowed here');
    }
    if (request.photoId !== undefined && !(await this.dependencies.photos.exists(tables, request.photoId))) {
      return fail('unknown photo');
    }
    const place = await locate(this.dependencies.places, subject.place);
    const complaint: StaffComplaint = {
      complaintId: randomUUID(),
      filerRef: request.filerRef,
      filerRole: filer.role,
      aboutPersonId: request.aboutPersonId,
      ...knownFields({ siteId: place.siteId, zoneId: place.zoneId, districtId: place.districtId }),
      text,
      ...knownFields({ photoId: request.photoId }),
      filedAt: this.now(),
      state: 'filed',
      // The level directly above the filer: an inspector answers to the district's member, a member to the Chair.
      handledBy: filer.role === 'inspector' && place.districtId !== undefined ? 'member' : 'chair',
    };
    await tables.insert(COMPLAINTS_TABLE, complaint.complaintId, complaint);
    return succeed(complaint);
  }

  /** Gives an open case to an inspector or a member with scope over its place, neither its filer nor its subject. */
  async assign(tables: TableAccess, actor: PersonId, caseId: string, assigneeId: PersonId): Promise<Result<ComplaintCase, HandleComplaintRefusal>> {
    const found = await this.handleable(tables, actor, caseId);
    if (!found.ok) {
      return found;
    }
    const handled = caseOf(found.value);
    const assignee = await this.dependencies.authorization.postOf(assigneeId);
    const eligible =
      assignee !== undefined &&
      INVESTIGATOR_ROLES.includes(assignee.role) &&
      assigneeId !== handled.filerRef &&
      assigneeId !== handled.aboutPersonId &&
      (await this.dependencies.authorization.may(assigneeId, ASSIGN_COMPLAINT_OPERATION, scopeOf(handled)));
    if (!eligible) {
      return fail('cannot assign this person');
    }
    return succeed(await this.update(tables, found.value, { state: 'assigned', assignedTo: assigneeId, assignedBy: actor, assignedAt: this.now() }));
  }

  /** A member passes a case of their district to the Chair, with a reason; from then on only the Chair handles it. */
  async escalate(tables: TableAccess, actor: PersonId, caseId: string, reason: string): Promise<Result<ComplaintCase, HandleComplaintRefusal>> {
    const why = reason.trim();
    if (why === '') {
      return fail('reason required');
    }
    const found = await this.handleable(tables, actor, caseId);
    if (!found.ok) {
      return found;
    }
    return succeed(await this.update(tables, found.value, { handledBy: 'chair', escalatedBy: actor, escalationReason: why, escalatedAt: this.now() }));
  }

  async decide(tables: TableAccess, actor: PersonId, caseId: string, decision: string, reason: string): Promise<Result<ComplaintCase, HandleComplaintRefusal>> {
    const chosen = DECISIONS.find((known) => known === decision);
    if (chosen === undefined) {
      return fail('decision must be upheld or dismissed');
    }
    const why = reason.trim();
    if (why === '') {
      return fail('reason required');
    }
    const found = await this.handleable(tables, actor, caseId);
    if (!found.ok) {
      return found;
    }
    return succeed(await this.update(tables, found.value, { state: chosen, decidedBy: actor, decisionReason: why, decidedAt: this.now() }));
  }

  /**
   * The cases a person sees, oldest first: the ones they filed or were given to look into, and, for a member or the
   * Chair, every case inside their scope that is not about themselves.
   */
  async inbox(tables: TableAccess, reader: PersonId, view: InboxView): Promise<readonly ComplaintCase[]> {
    const post = await this.dependencies.authorization.postOf(reader);
    const oversees = post !== undefined && (post.role === 'member' || post.role === 'chair');
    const stored: StoredCase[] = [
      ...(await tables.list<StaffComplaint>(COMPLAINTS_TABLE)).map((record) => ({ table: COMPLAINTS_TABLE, record }) as const),
      ...(await tables.list<MisconductReport>(MISCONDUCT_REPORTS_TABLE)).map((record) => ({ table: MISCONDUCT_REPORTS_TABLE, record }) as const),
    ];
    const visible: ComplaintCase[] = [];
    for (const each of stored) {
      const listed = caseOf(each);
      if (OPEN_STATES.includes(listed.state) !== (view === 'open')) {
        continue;
      }
      const own = listed.filerRef === reader || listed.assignedTo === reader;
      const oversight = oversees && listed.aboutPersonId !== reader && (await this.dependencies.authorization.may(reader, COMPLAINTS_INBOX_OPERATION, scopeOf(listed)));
      if (own || oversight) {
        visible.push(listed);
      }
    }
    return visible.sort((left, right) => left.filedAt.localeCompare(right.filedAt));
  }

  /**
   * The case, if the actor may handle it now: the Chair handles every case; a member of the case's place handles the
   * ones at member level; nobody handles a case about themselves; a decided case is closed.
   */
  private async handleable(tables: TableAccess, actor: PersonId, caseId: string): Promise<Result<StoredCase, HandleComplaintRefusal>> {
    const found = await this.find(tables, caseId);
    if (found === undefined) {
      return fail('unknown complaint');
    }
    const handled = caseOf(found);
    const post = await this.dependencies.authorization.postOf(actor);
    const levelAllows = post?.role === 'chair' || (post?.role === 'member' && handled.handledBy === 'member');
    if (!levelAllows || actor === handled.aboutPersonId || !(await this.dependencies.authorization.may(actor, DECIDE_COMPLAINT_OPERATION, scopeOf(handled)))) {
      return fail('not allowed here');
    }
    if (!OPEN_STATES.includes(handled.state)) {
      return fail('already decided');
    }
    return succeed(found);
  }

  private async find(tables: TableAccess, caseId: string): Promise<StoredCase | undefined> {
    const complaint = await tables.read<StaffComplaint>(COMPLAINTS_TABLE, caseId);
    if (complaint !== undefined) {
      return { table: COMPLAINTS_TABLE, record: complaint };
    }
    const report = await tables.read<MisconductReport>(MISCONDUCT_REPORTS_TABLE, caseId);
    return report === undefined ? undefined : { table: MISCONDUCT_REPORTS_TABLE, record: report };
  }

  private async update(tables: TableAccess, found: StoredCase, change: Partial<CaseHandling>): Promise<ComplaintCase> {
    if (found.table === COMPLAINTS_TABLE) {
      const record: StaffComplaint = { ...found.record, ...change };
      await tables.replace(COMPLAINTS_TABLE, record.complaintId, record);
      return caseOf({ table: COMPLAINTS_TABLE, record });
    }
    const record: MisconductReport = { ...found.record, ...change };
    await tables.replace(MISCONDUCT_REPORTS_TABLE, record.reportId, record);
    return caseOf({ table: MISCONDUCT_REPORTS_TABLE, record });
  }

  private now(): string {
    return this.dependencies.clock.now().toISOString();
  }
}

/** A stored complaint or report as one case; a driver's report not yet escalated is its district member's (the Chair's, with no district). */
function caseOf(stored: StoredCase): ComplaintCase {
  if (stored.table === COMPLAINTS_TABLE) {
    const { complaintId, ...rest } = stored.record;
    return { caseId: complaintId, kind: 'staff complaint', ...rest };
  }
  const { reportId, handledBy, ...rest } = stored.record;
  return { caseId: reportId, kind: 'driver report', ...rest, handledBy: handledBy ?? (rest.districtId === undefined ? 'chair' : 'member') };
}
