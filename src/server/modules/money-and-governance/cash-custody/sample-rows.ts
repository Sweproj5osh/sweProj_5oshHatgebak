import type { Clock } from '../../../shared/clock';
import type { PersonId, ZoneId } from '../../../shared/identifiers';
import type { TableAccess } from '../../../shared/unit-of-work';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../../identity-and-registry/sites-and-areas/index';
import { cairoDay } from '../payments/index';
import { DEPOSITS_TABLE, type StoredDeposit } from './deposit-ledger';

/**
 * What the sample bodies of this module's decisions name (`examples.valid`), so the audit-coverage harness (F5, P26 Q10)
 * can run them: a recorded deposit at `site-1`, which lies in `zone-1` of `district-1`, and the inspector `inspector-1`
 * (the harness signs its tokens as `<role>-1`) posted to that zone, so the zone check passes. Seeded through the owning
 * modules' own stores, as the licensing module seeds its samples.
 */
export const SAMPLE_SITE = 'site-1';
export const SAMPLE_ZONE = 'zone-1';
export const SAMPLE_DISTRICT = 'district-1';
export const SAMPLE_ATTENDANT = 'attendant-1';
export const SAMPLE_INSPECTOR = 'inspector-1';
export const SAMPLE_DEPOSIT = 'deposit-sample';
export const SAMPLE_AMOUNT = 45;

const SAMPLE_OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2195 },
];

type SampleSeeder = (database: TableAccess) => Promise<void>;

/** District 1 with zone 1 and site 1 inside it, unless the registry already knows them. */
export async function seedSamplePlaces(database: TableAccess): Promise<void> {
  const { places } = createSitesStores();
  if ((await places.district(database, SAMPLE_DISTRICT)) === undefined) {
    await places.addDistrict(database, { districtId: SAMPLE_DISTRICT, label: 'Zamalek' });
  }
  if ((await places.zone(database, SAMPLE_ZONE)) === undefined) {
    await places.addZone(database, { zoneId: SAMPLE_ZONE, districtId: SAMPLE_DISTRICT, label: 'Zamalek zone 1' });
  }
  if ((await places.site(database, SAMPLE_SITE)) === undefined) {
    await places.addSite(database, { siteId: SAMPLE_SITE, zoneId: SAMPLE_ZONE, label: '26 July Street', outline: SAMPLE_OUTLINE });
  }
}

/** An active inspector posted to the zone, so Authorization lets them decide about the zone's sites. */
export async function seedInspectorOfZone(database: TableAccess, inspectorId: PersonId, zoneId: ZoneId): Promise<void> {
  const accounts = createAccountsStores();
  if ((await accounts.people.find(database, inspectorId)) === undefined) {
    await accounts.people.add(database, { personId: inspectorId, role: 'inspector', status: 'active', erased: false });
  }
  await accounts.accessFacts.update(database, inspectorId, (facts) => ({ ...facts, inspectorZoneId: zoneId }));
}

/** The places, the inspector and one recorded deposit at site 1, for the sample confirmation and rejection. */
export function seedRecordedSampleDeposit(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedSamplePlaces(database);
    await seedInspectorOfZone(database, SAMPLE_INSPECTOR, SAMPLE_ZONE);
    const now = clock.now();
    const deposit: StoredDeposit = {
      depositId: SAMPLE_DEPOSIT,
      attendantId: SAMPLE_ATTENDANT,
      siteId: SAMPLE_SITE,
      shiftDay: cairoDay(now),
      amount: SAMPLE_AMOUNT,
      state: 'recorded',
      receipt: { receiptNumber: `DEP-${cairoDay(now).replaceAll('-', '')}-${SAMPLE_SITE}-001`, text: 'Cash deposit receipt (sample)' },
      recordedAt: now.toISOString(),
      requestId: 'cash-custody-sample-deposit',
    };
    await database.insert(DEPOSITS_TABLE, deposit.depositId, deposit);
  };
}
