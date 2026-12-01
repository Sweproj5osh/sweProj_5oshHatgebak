import type { Clock } from '../../shared/clock';
import type { PersonId, Role } from '../../shared/identifiers';
import type { TableAccess } from '../../shared/unit-of-work';
import { createAccountsStores } from '../identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../identity-and-registry/sites-and-areas/index';
import { seedCommitteeAndSite } from '../money-and-governance/approvals/index';
import type { StaffComplaint } from './complaints';
import type { RoadBlockReport } from './inspections';
import { COMPLAINTS_TABLE, ROAD_BLOCK_REPORTS_TABLE } from './tables';

/**
 * What the sample bodies of the staff-side writes name (`examples.valid`), so the audit-coverage harness (F5, P26 Q10)
 * can run them: the committee and `site-1` of zone 1 in district 1 (`seedCommitteeAndSite`), inspectors 1 and 2 posted
 * to zone 1, attendant 1 licensed at site 1 (the harness signs its tokens as `<role>-1`), a complaint by inspector 1
 * about attendant 1, and road-block reports by attendant 1, one waiting and one confirmed.
 */
export const SAMPLE_COMPLAINT = 'complaint-sample-1';
export const SAMPLE_ROAD_BLOCK_REPORT = 'road-block-sample-reported';
export const SAMPLE_CONFIRMED_ROAD_BLOCK = 'road-block-sample-confirmed';
export const SAMPLE_SITE = 'site-1';

type SampleSeeder = (database: TableAccess) => Promise<void>;

export async function seedStaffAtSite(database: TableAccess): Promise<void> {
  await seedCommitteeAndSite(database);
  const accounts = createAccountsStores();
  await addPersonOnce(database, 'inspector-1', 'inspector');
  await addPersonOnce(database, 'inspector-2', 'inspector');
  await addPersonOnce(database, 'attendant-1', 'attendant');
  for (const inspector of ['inspector-1', 'inspector-2']) {
    await accounts.accessFacts.update(database, inspector, (facts) => ({ ...facts, inspectorZoneId: 'zone-1' }));
  }
  await accounts.accessFacts.update(database, 'attendant-1', (facts) => ({ ...facts, attendantSiteId: SAMPLE_SITE, licenceState: 'valid' }));
}

export function seedSampleComplaint(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedStaffAtSite(database);
    if ((await database.read(COMPLAINTS_TABLE, SAMPLE_COMPLAINT)) !== undefined) {
      return;
    }
    const complaint: StaffComplaint = {
      complaintId: SAMPLE_COMPLAINT,
      filerRef: 'inspector-1',
      filerRole: 'inspector',
      aboutPersonId: 'attendant-1',
      siteId: SAMPLE_SITE,
      zoneId: 'zone-1',
      districtId: 'district-1',
      text: 'Asked drivers for double the posted price',
      filedAt: clock.now().toISOString(),
      state: 'filed',
      handledBy: 'member',
    };
    await database.insert(COMPLAINTS_TABLE, complaint.complaintId, complaint);
  };
}

export function seedSampleRoadBlockReports(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedStaffAtSite(database);
    const now = clock.now().toISOString();
    const reported: RoadBlockReport = {
      reportId: SAMPLE_ROAD_BLOCK_REPORT,
      siteId: SAMPLE_SITE,
      zoneId: 'zone-1',
      districtId: 'district-1',
      reporterRef: 'attendant-1',
      text: 'A truck is parked across the entrance',
      reportedAt: now,
      state: 'reported',
    };
    const confirmed: RoadBlockReport = { ...reported, reportId: SAMPLE_CONFIRMED_ROAD_BLOCK, state: 'confirmed', decidedBy: 'inspector-2', decidedAt: now };
    for (const report of [reported, confirmed]) {
      if ((await database.read(ROAD_BLOCK_REPORTS_TABLE, report.reportId)) === undefined) {
        await database.insert(ROAD_BLOCK_REPORTS_TABLE, report.reportId, report);
      }
    }
  };
}

/** The confirmed sample report with the block it placed, for the sample clearance; the waiting one is not blocking anything. */
export function seedSampleRoadBlock(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedSampleRoadBlockReports(clock)(database);
    const { roadBlocks } = createSitesStores();
    if ((await roadBlocks.blockOf(database, SAMPLE_SITE)) === undefined) {
      await roadBlocks.add(database, { siteId: SAMPLE_SITE, reportId: SAMPLE_CONFIRMED_ROAD_BLOCK, blockedSince: clock.now().toISOString() });
    }
  };
}

async function addPersonOnce(database: TableAccess, personId: PersonId, role: Role): Promise<void> {
  const { people } = createAccountsStores();
  if ((await people.find(database, personId)) === undefined) {
    await people.add(database, { personId, role, status: 'active', erased: false });
  }
}
