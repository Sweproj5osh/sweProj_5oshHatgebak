/**
 * The committee dashboard's data layer (Zeyad's slice of the team work plan): the money check per district and site,
 * a site's drill-down, the hourly occupancy, the audit log the reader may see and the chain check. Reads only: the app
 * holds no business rule (Rule A) and every number, time and ranking comes from the server (Rule I, Rule G).
 */
import { asRecord, optionalString, requiredBoolean, requiredList, requiredNumber, requiredRecord, requiredString, type ServerAnswer } from '../server-answer';
import { ServerCall, ServerRefusedError, ServerTransportError, type EntryPointHandle } from '../server-call';
import {
  COMMITTEE_AUDIT_LOG_PATH,
  COMMITTEE_AUDIT_VERIFICATION_PATH,
  COMMITTEE_MONEY_CHECK_PATH,
  COMMITTEE_OCCUPANCY_PATH,
  COMMITTEE_SITE_MONEY_CHECK_PATH,
} from './committee-routes';

export interface MoneyFigures {
  readonly due: number;
  readonly paidInApp: number;
  readonly cashTicked: number;
  readonly depositsConfirmed: number;
  readonly gap: number;
}

export interface SiteMoney {
  readonly siteId: string;
  readonly zoneId: string;
  readonly districtId: string;
  readonly label: string;
  readonly figures: MoneyFigures;
}

export interface DistrictMoney {
  readonly districtId: string;
  readonly totals: MoneyFigures;
  readonly sites: readonly SiteMoney[];
}

export interface MoneyDashboard {
  readonly month: string;
  readonly districts: readonly DistrictMoney[];
}

export interface ClosedTicketLine {
  readonly ticketId: string;
  readonly closedAt: string;
  readonly fee: number;
  readonly paymentStatus: string;
}

export interface DepositLine {
  readonly depositId: string;
  readonly amount: number;
  readonly state: string;
  readonly shiftDay: string;
}

export interface SiteMoneyDetail {
  readonly month: string;
  readonly site: Omit<SiteMoney, 'figures'>;
  readonly figures: MoneyFigures;
  readonly tickets: readonly ClosedTicketLine[];
  readonly deposits: readonly DepositLine[];
}

export interface OccupancyHour {
  readonly hour: string;
  readonly openTickets: number;
  readonly capacity: number;
}

export interface AuditLine {
  readonly id: number;
  readonly recordedAt: string;
  readonly operation: string;
  readonly actorKind: string;
  readonly personId?: string;
  readonly role?: string;
  readonly requestId: string;
  readonly reason?: string;
}

export interface MoneyCheckQuery {
  /** `YYYY-MM` in Cairo time; absent, the server answers the current month. */
  readonly month?: string;
  /** A member's own district; the Chair may name one or none for all. */
  readonly districtId?: string;
}

export function createCommitteeClient(handle: EntryPointHandle, token: string) {
  const server = new ServerCall({ handle, token: () => token });
  const query = (asked: Readonly<Record<string, string | undefined>>): Record<string, string> =>
    Object.fromEntries(Object.entries(asked).filter((entry): entry is [string, string] => entry[1] !== undefined));

  return {
    async moneyCheck(asked: MoneyCheckQuery = {}): Promise<MoneyDashboard> {
      const answer = await server.read(COMMITTEE_MONEY_CHECK_PATH, query({ month: asked.month, districtId: asked.districtId }));
      return { month: requiredString(answer, 'month'), districts: requiredList(answer, 'districts').map((value) => readDistrict(asRecord(value))) };
    },
    async siteMoneyCheck(siteId: string, month?: string): Promise<SiteMoneyDetail> {
      const answer = await server.read(COMMITTEE_SITE_MONEY_CHECK_PATH, query({ siteId, month }));
      const site = requiredRecord(answer, 'site');
      return {
        month: requiredString(answer, 'month'),
        site: { siteId: requiredString(site, 'siteId'), zoneId: requiredString(site, 'zoneId'), districtId: requiredString(site, 'districtId'), label: requiredString(site, 'label') },
        figures: readFigures(requiredRecord(answer, 'figures')),
        tickets: requiredList(answer, 'tickets').map((value) => readTicketLine(asRecord(value))),
        deposits: requiredList(answer, 'deposits').map((value) => readDepositLine(asRecord(value))),
      };
    },
    async occupancy(siteId: string, hours?: number): Promise<readonly OccupancyHour[]> {
      const answer = await server.read(COMMITTEE_OCCUPANCY_PATH, query({ siteId, hours: hours === undefined ? undefined : String(hours) }));
      return requiredList(answer, 'snapshots').map((value) => {
        const row = asRecord(value);
        return { hour: requiredString(row, 'hour'), openTickets: requiredNumber(row, 'openTickets'), capacity: requiredNumber(row, 'capacity') };
      });
    },
    async auditLog(districtId?: string): Promise<readonly AuditLine[]> {
      const answer = await server.read(COMMITTEE_AUDIT_LOG_PATH, query({ districtId }));
      return requiredList(answer, 'entries').map((value) => readAuditLine(asRecord(value)));
    },
    async auditChainIntact(): Promise<boolean> {
      return requiredBoolean(await server.read(COMMITTEE_AUDIT_VERIFICATION_PATH, {}), 'chainIntact');
    },
  };
}

export type CommitteeClient = ReturnType<typeof createCommitteeClient>;

/** What the screen shows for a failure: a lost connection says so plainly, a refusal shows the server's word. */
export function committeeError(error: unknown): string {
  if (error instanceof ServerTransportError) return 'No connection. Nothing was sent; check the signal and try again.';
  if (error instanceof ServerRefusedError && error.refusal.startsWith('no operation at')) return 'This action is unavailable on the server.';
  if (error instanceof ServerRefusedError) return error.refusal;
  return 'The request could not be completed.';
}

function readFigures(figures: ServerAnswer): MoneyFigures {
  return {
    due: requiredNumber(figures, 'due'),
    paidInApp: requiredNumber(figures, 'paidInApp'),
    cashTicked: requiredNumber(figures, 'cashTicked'),
    depositsConfirmed: requiredNumber(figures, 'depositsConfirmed'),
    gap: requiredNumber(figures, 'gap'),
  };
}

function readDistrict(district: ServerAnswer): DistrictMoney {
  return {
    districtId: requiredString(district, 'districtId'),
    totals: readFigures(requiredRecord(district, 'totals')),
    sites: requiredList(district, 'sites').map((value) => {
      const site = asRecord(value);
      return {
        siteId: requiredString(site, 'siteId'),
        zoneId: requiredString(site, 'zoneId'),
        districtId: requiredString(site, 'districtId'),
        label: requiredString(site, 'label'),
        figures: readFigures(requiredRecord(site, 'figures')),
      };
    }),
  };
}

function readTicketLine(line: ServerAnswer): ClosedTicketLine {
  return { ticketId: requiredString(line, 'ticketId'), closedAt: requiredString(line, 'closedAt'), fee: requiredNumber(line, 'fee'), paymentStatus: requiredString(line, 'paymentStatus') };
}

function readDepositLine(line: ServerAnswer): DepositLine {
  return { depositId: requiredString(line, 'depositId'), amount: requiredNumber(line, 'amount'), state: requiredString(line, 'state'), shiftDay: requiredString(line, 'shiftDay') };
}

function readAuditLine(entry: ServerAnswer): AuditLine {
  const optional = (field: string) => {
    const value = optionalString(entry, field);
    return value === undefined ? {} : { [field]: value };
  };
  return {
    id: requiredNumber(entry, 'id'),
    recordedAt: requiredString(entry, 'recordedAt'),
    operation: requiredString(entry, 'operation'),
    actorKind: requiredString(entry, 'actorKind'),
    requestId: requiredString(entry, 'requestId'),
    ...optional('personId'),
    ...optional('role'),
    ...optional('reason'),
  };
}
