import type {
  ApplyVersionOutcome,
  PriceList,
  PriceListOptions,
  PriceLookup,
  PriceVersion,
} from './index';

/** One stored version together with the moment it starts, as milliseconds, so lookups never parse text. */
interface StoredVersion {
  readonly startsAtMilliseconds: number;
  readonly version: PriceVersion;
}

/**
 * Each site's versions are one table of the committee_prices schema (migration 0007), keyed by the start moment, so
 * the database itself refuses a second version that starts at the same moment, even from another server copy.
 */
const VERSIONS_TABLE_PREFIX = 'committee_prices.versions:';

/**
 * The committee's dated price versions, kept per site in PostgreSQL (task B3, ADR-21).
 *
 * A version is never edited: a price change is a new version with a later start. A lookup returns the version with the
 * latest start that is not after the asked moment. A new version is accepted only when the approvals check passes for
 * exactly its prices, and `applyApprovedVersion` is the only way to add one.
 */
export function createPriceList(options: PriceListOptions): PriceList {
  const { tables } = options;
  /** The applies of this price list, one at a time, so two versions arriving together cannot both pass the check. */
  let previousApply: Promise<unknown> = Promise.resolve();

  async function versionsOf(siteId: string): Promise<StoredVersion[]> {
    const stored = await tables.list<StoredVersion>(versionsTableOf(siteId));
    return [...stored].sort((first, second) => first.startsAtMilliseconds - second.startsAtMilliseconds);
  }

  async function apply(version: PriceVersion, approvalRequestId: string): Promise<ApplyVersionOutcome> {
    if (approvalRequestId === '' || !(await options.isApproved(approvalRequestId, version))) {
      return { applied: false, reason: 'approval request not approved' };
    }
    if (!isWellFormed(version)) {
      return { applied: false, reason: 'invalid price version' };
    }
    const startsAtMilliseconds = Date.parse(version.validFrom);
    const table = versionsTableOf(version.siteId);
    const key = String(startsAtMilliseconds);
    if ((await tables.read(table, key)) !== undefined) {
      return { applied: false, reason: 'a version already starts at that moment' };
    }
    const stored: StoredVersion = { startsAtMilliseconds, version: { ...version } };
    await tables.insert(table, key, stored);
    return { applied: true };
  }

  return {
    async versionValidAt(siteId: string, moment: Date): Promise<PriceLookup> {
      const momentInMilliseconds = moment.getTime();
      if (Number.isNaN(momentInMilliseconds)) {
        return noPriceKnown;
      }
      const versions = await versionsOf(siteId);
      const stored = versions[indexOfLastStartingAtOrBefore(versions, momentInMilliseconds)];
      return stored === undefined ? noPriceKnown : { found: true, version: stored.version };
    },

    async versionsFor(siteId: string): Promise<readonly PriceVersion[]> {
      return (await versionsOf(siteId)).map((stored) => stored.version);
    },

    applyApprovedVersion(version: PriceVersion, approvalRequestId: string): Promise<ApplyVersionOutcome> {
      const outcome = previousApply.then(() => apply(version, approvalRequestId));
      // The next apply waits for this one to finish either way; a failure still reaches this caller through `outcome`.
      previousApply = outcome.then(
        () => undefined,
        () => undefined,
      );
      return outcome;
    },
  };
}

const noPriceKnown: PriceLookup = { found: false, reason: 'no price known' };

function versionsTableOf(siteId: string): string {
  return `${VERSIONS_TABLE_PREFIX}${siteId}`;
}

/** The position of the last version that starts at or before the moment, or -1 when every version starts later. */
function indexOfLastStartingAtOrBefore(versions: readonly StoredVersion[], momentInMilliseconds: number): number {
  let low = 0;
  let high = versions.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const middleStart = versions[middle]?.startsAtMilliseconds;
    if (middleStart !== undefined && middleStart <= momentInMilliseconds) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function isWellFormed(version: PriceVersion): boolean {
  return (
    version.siteId !== '' &&
    version.versionId !== '' &&
    !Number.isNaN(Date.parse(version.validFrom)) &&
    isWholePounds(version.firstHourFee) &&
    isWholePounds(version.eachLaterHourFee) &&
    isWholePounds(version.dailyCap)
  );
}

function isWholePounds(amount: number): boolean {
  return Number.isInteger(amount) && amount >= 0;
}
