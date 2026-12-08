import pg from 'pg';
import { PostgresAuditLogStore } from '../adapters/postgres/postgres-audit-log-store';
import { PostgresDatabase } from '../adapters/postgres/postgres-database';
import { PostgresOutboxStore } from '../adapters/postgres/postgres-outbox-store';
import { PostgresSlidingWindowRateLimiter } from '../adapters/postgres/postgres-rate-limiter';
import { withoutPublicLimits } from '../http/rate-limits';
import { PostgresResponseStore } from '../adapters/postgres/postgres-response-store';
import { PostgresTicketStore } from '../adapters/postgres/postgres-ticket-store';
import {
  createAccountsAndAccessControl,
  createAccountsStores,
  operations as accountsOperations,
  RecordingSignInCodeSender,
  type AccountsAndAccessControl,
  type CarPresence,
} from '../modules/identity-and-registry/accounts-and-access-control/index';
import { createHashChainedAuditTrail, operations as auditLogOperations, type AuditTrail } from '../modules/foundation/audit-log/index';
import { operations as exportsOperations } from '../modules/foundation/exports/index';
import { createApprovals, LICENCE_APPROVAL_VERIFIER, operations as approvalsOperations, priceChangeOf, type Approvals, type ApprovalsDependencies } from '../modules/money-and-governance/approvals/index';
import { createCashCustody, operations as cashCustodyOperations, type CashCustody } from '../modules/money-and-governance/cash-custody/index';
import { operations as waiversOperations } from '../modules/money-and-governance/waivers/index';
import { operations as committeeListsOperations } from '../modules/money-and-governance/committee-lists/index';
import { operations as disputesOperations } from '../modules/money-and-governance/disputes/index';
import {
  createFakePaymentGateway,
  createPayments,
  operations as paymentsOperations,
  type PaymentGateway,
  type Payments,
} from '../modules/money-and-governance/payments/index';
import { operations as priceHistoryOperations } from '../modules/money-and-governance/price-history/index';
import { createMoneyCheck, operations as moneyCheckOperations, type MoneyCheck } from '../modules/money-and-governance/money-check-dashboard/index';
import { createOutboxDeliveryJob } from '../modules/foundation/jobs/outbox-delivery-job';
import { createRetentionJob } from '../modules/foundation/jobs/retention-job';
import { createStaleTicketJob } from '../modules/foundation/jobs/stale-ticket-job';
import { createScheduler, type JobRunReport, type ScheduledJob, type Scheduler } from '../modules/foundation/scheduler/index';
import { createFarAwayScanFlags, createRefusedScanCounter, operations as signalsOperations, signalJobs, type AttendantPlace } from '../modules/foundation/signals/index';
import { createFeeCalculator, createPriceList, type FeeCalculator, type PriceList, type PriceListOptions } from '../modules/parking-and-prices/committee-prices/index';
import {
  createLicensingAssignmentAttendance,
  createLicensingStores,
  operations as licensingOperations,
  type LicensingAssignmentAttendance,
} from '../modules/identity-and-registry/licensing-assignment-attendance/index';
import {
  createSiteLocator,
  createSiteRegistry,
  createSitesStores,
  operations as sitesOperations,
  type FreeSpaceSource,
  type PriceSource,
  type SiteRegistry,
} from '../modules/identity-and-registry/sites-and-areas/index';
import {
  createTicketClosing,
  createUnpaidBlock,
  operations as ticketingOperations,
  type CarOwnership,
  type FarAwayScanFlags,
  type RefusedScans,
  type PlateLookup,
  type TicketStore,
  type TicketingSites,
} from '../modules/parking-and-prices/ticketing/index';
import { createTicketCounts } from '../modules/parking-and-prices/ticketing/index';
import { SystemClock, type Clock } from '../shared/clock';
import type { EventSubscriber } from '../shared/events/event';
import { createMessagesAndComplaints, messagesOperations, RecordingMessageDelivery, type MessagesAndComplaints } from '../modules/messages-and-complaints/index';
import { OutboxDeliveryJob } from '../shared/events/outbox-delivery-job';
import { KeyedSerialQueue } from '../shared/keyed-serial-queue';
import type { Operation } from '../shared/operation-contract';
import { succeed } from '../shared/result';
import { SerialQueue } from '../shared/serial-queue';
import type { SystemActions } from '../shared/system-action';
import type { TokenIssuer } from '../shared/token-issuer';
import type { TableAccess } from '../shared/unit-of-work';
import type { AccessChecks } from '../http/auth/access-checks';
import { PermissionTable } from '../http/auth/permission-table';
import { createTokenIssuer } from '../http/auth/token-issuer';
import { bootstrapFirstChair, type BootstrapOutcome } from './bootstrap';
import { createPendingPaymentsJob } from './pending-payments-job';
import { createRequestHandler, type RequestHandler } from '../http/handle-request';
import { createSystemActions } from '../http/system-actions';
import { foundationOperations } from './foundation-operations';
import { OperationRegistry } from '../http/registry';
import type { UnitOfWorkResourcesFactory } from '../http/unit-of-work-resources';

/** What the modules' `operations(dependencies)` exports need. Each owner adds the fields their module needs (P4). */
export interface ModuleDependencies {
  /** Lino's accounts and access control module as composed (Area 2). */
  readonly accounts: AccountsAndAccessControl;
  /** Karim's approvals desk as composed: members file, the Chair approves or rejects (team work plan). */
  readonly approvals: Approvals;
  /** The audit trail read outside any transaction. */
  readonly audit: AuditTrail;
  /** Ticketing: whether a car belongs to a person; Lino's PersonalData fills it (P28 #32). */
  readonly carOwnership: CarOwnership;
  /** Amina's cash custody module as composed (Area 4): deposits with system-issued receipts, confirmed by the zone's inspector (ADR-12). */
  readonly cashCustody: CashCustody;
  readonly clock: Clock;
  /** Where ticketing flags a scan far from its site (task B15); the signals component keeps and serves the flags. */
  readonly farAwayScans: FarAwayScanFlags;
  /** Where ticketing counts a refused driver scan (SR9, ADR-32); the signals component keeps and serves the count. */
  readonly refusedScans: RefusedScans;
  /** Ticketing asks this for every fee and never computes one (Rule C). */
  readonly fees: FeeCalculator;
  /** Lino's licensing, assignment and attendance module as composed (Area 2). */
  readonly licensing: LicensingAssignmentAttendance;
  /** Messages & Complaints as composed: reports, complaints, inspections, road blocks, mismatches, ratings, photos and notifications (ADR-27, ADR-29, ADR-32). */
  readonly messages: MessagesAndComplaints;
  /** The money check over the committed tables (tasks C16, C17; Zeyad's slice), read by its own operations and the exports. */
  readonly moneyCheck: MoneyCheck;
  /** The payment provider behind Amina's port (ADR-11). The fake is the server's provider too: payment stays simulated (the team's work plan dropped C18). */
  readonly paymentGateway: PaymentGateway;
  /** Amina's payments module as composed (Area 4): the entry point, the reconciliation job and the tests share this one instance. */
  readonly payments: Payments;
  /** Ticketing: the plate join for receipts, answered by Lino's PersonalData (A4, P28 #33). */
  readonly plates: PlateLookup;
  /** The committee's dated prices; written only by Approvals through it (B3, P28 #34). */
  readonly prices: PriceList;
  /** Keys the stored hash of every sign-in code (P23); the sign-in sample of the F5 harness seeds a code hashed with it. */
  readonly signInCodeSecret: string;
  /** Signs the site entry and exit codes; the clock-in and clock-out samples of the F5 harness carry a code signed with it. */
  readonly siteCodeSecret: string;
  /** Lino's site registry as composed (Area 2). */
  readonly siteRegistry: SiteRegistry;
  /** Ticketing: the site registry's codes, opening hours and capacity (Lino's Sites & Areas). */
  readonly sites: TicketingSites;
  readonly tickets: TicketStore;
  /** Mints a token at sign-in (Q4); the accounts module's signIn uses it. */
  readonly tokens: TokenIssuer;
}

/**
 * The one list of every operation the server exposes: each module's `operations(dependencies)` in alphabetical order
 * of module, then the foundation's own. An owner adds their module's line in their own pull request (P4). The fitness
 * functions and the tests build the registry through this same function, so they see exactly what the server runs.
 */
export function composeRegistry(dependencies: ModuleDependencies, additionalOperations: readonly Operation[] = []): OperationRegistry {
  return new OperationRegistry([
    ...accountsOperations(dependencies),
    ...approvalsOperations(dependencies),
    ...auditLogOperations(dependencies),
    ...exportsOperations(dependencies),
    ...cashCustodyOperations(dependencies),
    ...committeeListsOperations(dependencies),
    ...disputesOperations(dependencies),
    ...licensingOperations(dependencies),
    ...messagesOperations(dependencies),
    ...moneyCheckOperations(dependencies),
    ...paymentsOperations(dependencies),
    ...priceHistoryOperations(dependencies),
    ...signalsOperations({ siteRegistry: dependencies.siteRegistry, tickets: dependencies.tickets, clock: dependencies.clock }),
    ...sitesOperations(dependencies),
    ...ticketingOperations(dependencies),
    ...waiversOperations(dependencies),
    ...foundationOperations,
    ...additionalOperations,
  ]);
}

/** The declaration-reading fitness functions never issue a token; this secret only lets the registry be built. */
const INSPECTION_ONLY_SECRET = 'fitness-inspection-never-signs-a-real-token';

/**
 * The composed registry, for the fitness functions that read declarations only. Its database is a pool that never
 * connects: building the registry runs no statement, so the fitness functions need no database.
 */
export function composeDeclaredRegistry(): OperationRegistry {
  const database = new PostgresDatabase(new pg.Pool({ max: 1 }));
  const clock = new SystemClock();
  const audit = createHashChainedAuditTrail(new PostgresAuditLogStore(database.committed), clock);
  const tokens = createTokenIssuer(INSPECTION_ONLY_SECRET, clock);
  const tickets = new PostgresTicketStore();
  const area2 = composeArea2({
    database,
    clock,
    tokens,
    carPresence: carPresenceFrom({ store: tickets, database, clock }),
    signInCodeSecret: INSPECTION_ONLY_SECRET,
    siteCodeSecret: INSPECTION_ONLY_SECRET,
    mapSources: new LateBoundMapSources(),
    prototypeMode: false,
  });
  return composeRegistry(moduleDependenciesFor({ audit, clock, tokens, database }, area2, ticketingPortsFrom(area2), tickets, createFakePaymentGateway(), new RecordingMessageDelivery()));
}

export interface ApplicationOptions {
  /** The PostgreSQL database the application runs on (ADR-21); there is no other storage. */
  readonly database: PostgresDatabase;
  readonly tokenSecret: string;
  /**
   * The secret that signs site codes (`SITE_CODE_SECRET`) and the one that keys the stored sign-in code hashes. Absent,
   * the token secret keys them too: the tests have one secret to carry. main.ts passes the site one.
   */
  readonly siteCodeSecret?: string;
  readonly signInCodeSecret?: string;
  readonly clock?: Clock;
  /**
   * Prototype mode, development only (ADR-34): any sign-in code and any typed site code pass, and the sign-in rate
   * limits are lifted. main.ts sets it from `PROTOTYPE_MODE`; absent, it is off.
   */
  readonly prototypeMode?: boolean;
  /** Optional observer called each time a sign-in one-time code is issued, used by `main.ts` to write the code to the server console. */
  readonly onSignInCode?: (phone: string, code: string) => void;
  /** Who answers live status, bound site and scope in tests. Absent: everyone is live. The server never uses this. */
  readonly accessChecks?: AccessChecks;
  /** Test-only: the ports a test fills with its own fakes, in place of the stand-ins the test application uses. */
  readonly moduleDependencies?: Partial<ModuleDependencies>;
  /** Test-only operations registered beside the composed ones. */
  readonly additionalOperations?: readonly Operation[];
  /**
   * Transitional (see docs/team/QUESTIONS.md): the whole registry instead of the composed one, for tests already on main that
   * build their own list. New tests use `additionalOperations`.
   */
  readonly operations?: readonly Operation[];
  readonly subscribers?: readonly EventSubscriber[];
  /** Test-only jobs registered with the scheduler beside the composed ones. */
  readonly additionalJobs?: readonly ScheduledJob[];
}

export interface ComposedApplication {
  readonly handle: RequestHandler;
  readonly database: PostgresDatabase;
  /** The accounts module as composed, so the operator and the tests can register people and change their status. */
  readonly accounts: AccountsAndAccessControl;
  /** Where the sign-in codes end up (no messaging provider is chosen yet, Rule B): tests read them here. */
  readonly signInCodes: RecordingSignInCodeSender;
  readonly audit: AuditTrail;
  readonly outbox: PostgresOutboxStore;
  readonly outboxDelivery: OutboxDeliveryJob;
  /** The scheduler with every composed job registered (ADR-28); main.ts ticks it through `runDueJobs`. */
  readonly scheduler: Scheduler;
  /** The jobs the scheduler holds, in registration order, so a test can reach one by name. */
  readonly jobs: readonly ScheduledJob[];
  /** The audited unit of work for writes no person triggers, as the jobs use it. */
  readonly systemActions: SystemActions;
  readonly permissions: PermissionTable;
  readonly registry: OperationRegistry;
  /** What the modules' operations(dependencies) received, for tests that exercise a port such as the token issuer. */
  readonly moduleDependencies: ModuleDependencies;
  /** Amina's payments module as composed, so the tests reach its ledger and reads beside the entry point. */
  readonly payments: Payments;
  /** Messages & Complaints as composed, so the tests reach the desks and the recorded deliveries beside the entry point. */
  readonly messages: MessagesAndComplaints;
  /** Where the notifications end up (no messaging provider is chosen yet, Rule B): tests and the demo read them here. */
  readonly messageDeliveries: RecordingMessageDelivery;
  /** Creates the first Chair from the environment once (Q2); main.ts calls it at start-up. */
  bootstrapFirstChair(environment: NodeJS.ProcessEnv): Promise<BootstrapOutcome>;
  /** One scheduler tick at the server clock's now. */
  runDueJobs(): Promise<JobRunReport>;
}

/**
 * The server as `main.ts` runs it: the real accounts module answers live status, bound site and scope, and Area 2's
 * modules fill ticketing's site, car-ownership and plate ports (P26 Q8b, P27 Q3, P28 #32–#33).
 */
export function composeServer(
  options: Pick<ApplicationOptions, 'database' | 'tokenSecret' | 'siteCodeSecret' | 'signInCodeSecret' | 'clock' | 'moduleDependencies' | 'prototypeMode' | 'onSignInCode'>,
): ComposedApplication {
  return compose(options, {
    chooseAccessChecks: (accounts) => accounts.authorization,
    chooseTicketingPorts: ticketingPortsFrom,
    chooseCarPresence: (tickets) => carPresenceFrom(tickets),
  });
}

/** What differs between the server and the test application: who answers access checks, ticketing's ports and car presence. */
export interface StandIns {
  readonly chooseAccessChecks: (accounts: AccountsAndAccessControl) => AccessChecks;
  readonly chooseTicketingPorts: (area2: Area2Modules) => TicketingPorts;
  readonly chooseCarPresence: (tickets: TicketPresenceSource) => CarPresence;
}

/** What the car-presence adapter needs from ticketing: its store over the committed tables and the server clock. */
interface TicketPresenceSource {
  readonly store: TicketStore;
  readonly database: TableAccess;
  readonly clock: Clock;
}

/** The composition root: construction happens here and nowhere else (test-support passes its stand-ins). */
export function compose(options: ApplicationOptions, standIns: StandIns): ComposedApplication {
  const clock = options.clock ?? new SystemClock();
  const database = options.database;
  const outbox = new PostgresOutboxStore(database.committed, clock);
  const audit = createHashChainedAuditTrail(new PostgresAuditLogStore(database.committed), clock);
  const tokens = createTokenIssuer(options.tokenSecret, clock);
  const tickets = new PostgresTicketStore();
  const mapSources = new LateBoundMapSources();
  const area2 = composeArea2({
    database,
    clock,
    tokens,
    carPresence: standIns.chooseCarPresence({ store: tickets, database, clock }),
    signInCodeSecret: options.signInCodeSecret ?? options.tokenSecret,
    siteCodeSecret: options.siteCodeSecret ?? options.tokenSecret,
    mapSources,
    prototypeMode: options.prototypeMode === true,
    ...(options.onSignInCode === undefined ? {} : { onSignInCode: options.onSignInCode }),
  });
  const { accounts, signInCodes } = area2;
  const paymentGateway = options.moduleDependencies?.paymentGateway ?? createFakePaymentGateway();
  const messageDeliveries = new RecordingMessageDelivery();
  const moduleDependencies: ModuleDependencies = {
    ...moduleDependenciesFor({ audit, clock, tokens, database }, area2, standIns.chooseTicketingPorts(area2), tickets, paymentGateway, messageDeliveries),
    ...options.moduleDependencies,
  };
  mapSources.bind(mapSourcesFrom(moduleDependencies, database));
  const registry = registryFor(options, moduleDependencies);
  const permissions = new PermissionTable(registry.all());
  const chainCommits = new SerialQueue();
  const resources: UnitOfWorkResourcesFactory = {
    begin() {
      const transaction = database.begin();
      const auditInTransaction = createHashChainedAuditTrail(new PostgresAuditLogStore(transaction), clock);
      return {
        transaction,
        events: outbox.publisherBoundTo(transaction),
        appendAuditEntryAndCommit: (entry) =>
          chainCommits.run(async () => {
            await auditInTransaction.append(entry);
            await transaction.commit();
          }),
      };
    },
  };
  const systemActions = createSystemActions(resources);
  const outboxDelivery = new OutboxDeliveryJob(outbox, [...(options.subscribers ?? []), moduleDependencies.messages.notifier], clock);
  const scheduler = createScheduler({ database, reportFailure: (message) => console.error(message) });
  const jobs = [
    ...composedJobs(moduleDependencies, { database, systemActions, clock, outboxDelivery }),
    createPendingPaymentsJob(moduleDependencies.payments, resources),
    ...(options.additionalJobs ?? []),
  ];
  for (const job of jobs) {
    scheduler.register(job);
  }
  const handle = createRequestHandler({
    registry,
    permissions,
    tokenSecret: options.tokenSecret,
    clock,
    database,
    resources,
    accessChecks: standIns.chooseAccessChecks(accounts),
    responses: new PostgresResponseStore(database.committed, clock),
    writeLocks: new KeyedSerialQueue(),
    rateLimiter: options.prototypeMode === true ? withoutPublicLimits(new PostgresSlidingWindowRateLimiter(database, clock)) : new PostgresSlidingWindowRateLimiter(database, clock),
  });
  return {
    handle,
    database,
    accounts,
    signInCodes,
    audit,
    outbox,
    outboxDelivery,
    scheduler,
    jobs,
    systemActions,
    permissions,
    registry,
    moduleDependencies,
    payments: moduleDependencies.payments,
    messages: moduleDependencies.messages,
    messageDeliveries,
    bootstrapFirstChair: (environment) => bootstrapFirstChair(environment, { accounts, audit, resources }),
    runDueJobs: () => scheduler.runDueJobs(clock.now()),
  };
}

interface JobConstruction {
  readonly database: TableAccess;
  readonly systemActions: SystemActions;
  readonly clock: Clock;
  readonly outboxDelivery: OutboxDeliveryJob;
}

/**
 * The jobs the team owns (ADR-28): outbox delivery, the stale-ticket sweep (Z12), retention (Z13), the occupancy
 * snapshots and the licence-expiry flags (the signals). Owners add theirs here.
 */
function composedJobs(dependencies: ModuleDependencies, construction: JobConstruction): readonly ScheduledJob[] {
  const { database, systemActions, clock, outboxDelivery } = construction;
  const { sites, tickets, prices, fees, licensing, siteRegistry } = dependencies;
  const closing = createTicketClosing({ sites, store: tickets, clock, prices, fees });
  const placeOfAttendant = async (attendantId: string): Promise<AttendantPlace | undefined> => {
    const siteId = await licensing.assignments.siteOf(attendantId);
    const located = siteId === undefined ? undefined : await siteRegistry.locateSite(siteId);
    return siteId === undefined || located === undefined ? undefined : { siteId, ...located };
  };
  return [
    createOutboxDeliveryJob(outboxDelivery),
    createStaleTicketJob({ database, tickets, closing, systemActions, clock }),
    createRetentionJob({ tickets, systemActions, clock }),
    ...signalJobs({ database, tickets, sites, clock, licences: licensing.licences, placeOfAttendant, systemActions }),
  ];
}

function registryFor(options: ApplicationOptions, dependencies: ModuleDependencies): OperationRegistry {
  if (options.operations !== undefined) {
    return new OperationRegistry(options.operations);
  }
  return composeRegistry(dependencies, options.additionalOperations);
}

/**
 * The foundation's own dependencies plus Area 2's modules, the committee-prices and ticketing wiring over the given
 * ports, and Area 4's payments over Ticketing's store, PersonalData's plate join and the payment gateway.
 */
function moduleDependenciesFor(
  foundation: Pick<ModuleDependencies, 'audit' | 'clock' | 'tokens'> & { readonly database: TableAccess },
  area2: Area2Modules,
  ports: TicketingPorts,
  tickets: TicketStore,
  paymentGateway: PaymentGateway,
  messageDeliveries: RecordingMessageDelivery,
): ModuleDependencies {
  const { database, ...foundationDependencies } = foundation;
  const cashCustody = createCashCustody({ authorization: area2.accounts.authorization, places: area2.siteRegistry, clock: foundation.clock });
  const payments = createPayments({ gateway: paymentGateway, tickets, plates: area2.accounts.personalData, clock: foundation.clock });
  const approvals = createApprovals({
    authorization: area2.accounts.authorization,
    siteOfLicence: siteOfLicenceFrom(area2.licensing),
    places: area2.siteRegistry,
    licences: area2.licensing.licences,
    unpaidBlock: createUnpaidBlock({ store: tickets, clock: foundation.clock }),
    clock: foundation.clock,
  });
  return {
    ...foundationDependencies,
    accounts: area2.accounts,
    approvals,
    carOwnership: ports.carOwnership,
    cashCustody,
    farAwayScans: createFarAwayScanFlags(),
    refusedScans: createRefusedScanCounter({ database, siteRegistry: area2.siteRegistry, clock: foundation.clock }),
    fees: createFeeCalculator(),
    licensing: area2.licensing,
    messages: createMessagesAndComplaints({
      database,
      tickets,
      districtOfSite: async (siteId) => (await area2.siteRegistry.locateSite(siteId))?.districtId,
      authorization: area2.accounts.authorization,
      sites: area2.siteRegistry,
      cars: area2.accounts.personalData,
      delivery: messageDeliveries,
      clock: foundation.clock,
    }),
    moneyCheck: createMoneyCheck({ database, tickets, payments, cashCustody, sites: area2.siteRegistry }),
    paymentGateway,
    payments,
    plates: ports.plates,
    prices: createPriceList({
      isApproved: ports.isApproved ?? ((approvalRequestId, version) => approvals.readsOver(database).isApproved(approvalRequestId, priceChangeOf(version))),
      tables: database,
    }),
    signInCodeSecret: area2.signInCodeSecret,
    siteCodeSecret: area2.siteCodeSecret,
    siteRegistry: area2.siteRegistry,
    sites: ports.sites,
    tickets,
  };
}

interface Area2Construction {
  readonly database: TableAccess;
  readonly clock: Clock;
  readonly tokens: TokenIssuer;
  readonly carPresence: CarPresence;
  readonly signInCodeSecret: string;
  readonly siteCodeSecret: string;
  /** The map's two sources, bound once ticketing and the price list exist (they are built after Area 2). */
  readonly mapSources: FreeSpaceSource & PriceSource;
  readonly prototypeMode: boolean;
  readonly onSignInCode?: (phone: string, code: string) => void;
}

interface Area2Modules extends Pick<Area2Construction, 'signInCodeSecret' | 'siteCodeSecret'> {
  readonly accounts: AccountsAndAccessControl;
  readonly siteRegistry: SiteRegistry;
  readonly licensing: LicensingAssignmentAttendance;
  readonly signInCodes: RecordingSignInCodeSender;
}

/**
 * Area 2's three modules over one database, wired the way their ports ask (P26 Q8, P27 Q3): access control gets its
 * SiteLocator from the site registry's tables, the registry gets Authorization, licensing gets both.
 */
function composeArea2({ database, clock, tokens, carPresence, signInCodeSecret, siteCodeSecret, mapSources, prototypeMode, onSignInCode }: Area2Construction): Area2Modules {
  const sitesStores = createSitesStores();
  const signInCodes = new RecordingSignInCodeSender(onSignInCode);
  const accounts = createAccountsAndAccessControl({
    database,
    stores: createAccountsStores(),
    siteLocator: createSiteLocator(database, sitesStores),
    carPresence,
    signInCodeSender: signInCodes,
    tokenIssuer: tokens,
    signInCodeSecret,
    clock,
    prototypeMode,
  });
  const siteRegistry = createSiteRegistry({
    database,
    stores: sitesStores,
    authorization: accounts.authorization,
    siteCodeSecret,
    freeSpaces: mapSources,
    prices: mapSources,
    clock,
    prototypeMode,
  });
  const licensing = createLicensingAssignmentAttendance({
    database,
    stores: createLicensingStores(),
    authorization: accounts.authorization,
    accessFacts: accounts.accessFacts,
    registry: siteRegistry,
    approvals: LICENCE_APPROVAL_VERIFIER,
    clock,
  });
  return { accounts, siteRegistry, licensing, signInCodes, signInCodeSecret, siteCodeSecret };
}

/** The ports Ticketing and Committee Prices need from other modules, filled here by the composition root (P26 Q8b). */
export interface TicketingPorts {
  readonly sites: TicketingSites;
  readonly carOwnership: CarOwnership;
  readonly plates: PlateLookup;
  /**
   * A stand-in for the approvals check, for tests that add prices directly (the test application counts every approval
   * as approved). The server hands in none: it asks Approvals whether the request was approved for exactly these prices.
   */
  readonly isApproved?: PriceListOptions['isApproved'];
}

/**
 * The server's ports, answered by Area 2's modules (P27 Q3, P28 #32–#33): the registry verifies codes, hours and
 * capacity; PersonalData answers whose car it is and the plate for the receipt. The approvals check is not a port here:
 * the price list asks the composed Approvals (team work plan, step 3).
 */
function ticketingPortsFrom(area2: Area2Modules): TicketingPorts {
  return {
    sites: area2.siteRegistry,
    carOwnership: area2.accounts.personalData,
    plates: {
      readPlate: async (request) => {
        const served = await area2.accounts.personalData.readPlate(request);
        return served.ok ? succeed(served.value.plate) : served;
      },
    },
  };
}

/** How long after its ticket closed a car still counts as seen at the site, for the attendant's cash list and the inspector's look-up. */
const CAR_SEEN_AT_SITE_HOURS_AFTER_CLOSE = 24;

/**
 * Ticketing's word on where a car was seen (the server's CarPresence): an open ticket at the site, or one closed there
 * within the last CAR_SEEN_AT_SITE_HOURS_AFTER_CLOSE hours. Read from the committed tables, never from a stand-in.
 */
function carPresenceFrom({ store, database, clock }: TicketPresenceSource): CarPresence {
  return {
    carSeenAt: async (carRef, siteId) => {
      const now = clock.now();
      const since = new Date(now.getTime() - CAR_SEEN_AT_SITE_HOURS_AFTER_CLOSE * 60 * 60 * 1000);
      const [open, lately] = await Promise.all([store.listOpenAt(database, siteId), store.listClosedAt(database, siteId, since, now)]);
      return [...open, ...lately].some((ticket) => ticket.carRef === carRef);
    },
  };
}

/**
 * The map's free-space band and first-hour fee come from ticketing's counts and the committee's price list through two
 * ports (P26 Q8b). Area 2 is built before either exists, so the registry gets this holder, bound by `compose` once they
 * do; until then, and whenever a source throws, the registry shows an unknown band and no fee (ADR-09). Wired for the
 * driver's map of the team work plan (ADR-27).
 */
class LateBoundMapSources implements FreeSpaceSource, PriceSource {
  private sources: (FreeSpaceSource & PriceSource) | undefined;

  bind(sources: FreeSpaceSource & PriceSource): void {
    this.sources = sources;
  }

  freeSpaces(siteId: string): Promise<number> {
    return this.bound().freeSpaces(siteId);
  }

  firstHourFee(siteId: string, moment: Date): Promise<number | undefined> {
    return this.bound().firstHourFee(siteId, moment);
  }

  private bound(): FreeSpaceSource & PriceSource {
    if (this.sources === undefined) {
      throw new Error('the map sources are not bound yet');
    }
    return this.sources;
  }
}

/** Free spaces counted from the tickets (B11) and the first-hour fee of the price version valid at the moment (B3). */
function mapSourcesFrom({ sites, tickets, prices }: ModuleDependencies, database: TableAccess): FreeSpaceSource & PriceSource {
  const counts = createTicketCounts({ sites, store: tickets });
  return {
    freeSpaces: (siteId) => counts.freeSpaces(database, siteId),
    async firstHourFee(siteId, moment) {
      // A site the committee has not priced yet shows no fee; that is an answer, not a failure (PriceSource).
      const lookup = await prices.versionValidAt(siteId, moment);
      return lookup.found ? lookup.version.firstHourFee : undefined;
    },
  };
}

/**
 * Approvals' question "where does this licence's attendant work?", answered from Lino's licensing module: the licence
 * names its attendant, the assignment names the site. Undefined for an unknown licence or an unassigned attendant.
 */
function siteOfLicenceFrom(licensing: LicensingAssignmentAttendance): ApprovalsDependencies['siteOfLicence'] {
  return async (licenceId) => {
    const licence = (await licensing.licences.allLicences()).find((issued) => issued.licenceId === licenceId);
    return licence === undefined ? undefined : licensing.assignments.siteOf(licence.attendantId);
  };
}
