import { describe, expect, it } from 'vitest';
import { seedStaffAtSite } from '../../../server/modules/messages-and-complaints/sample-rows';
import { FixedClock } from '../../../server/shared/clock';
import type { PersonId, Role } from '../../../server/shared/identifiers';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor } from '../../../server/test-support/test-helpers';
import { createStaffClient } from '../staff/staff-client';
import { createReportsClient } from './reports-client';

/**
 * The committee's complaints and reports screen data layer, and the staff calls that feed it, over the composed
 * application in process (P12): district 1 holds zone 1 and `site-1`, with inspectors 1 and 2 and the licensed
 * attendant 1 (the staff samples of Messages & Complaints).
 */
const NOW = new Date('2026-12-01T10:00:00Z');

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  await seedStaffAtSite(application.database);
  let serial = 0;
  const ids = () => `reports-client-${String((serial += 1)).padStart(4, '0')}`;
  const staff = (role: Role, personId: PersonId = `${role}-1`) => createStaffClient(application.handle, tokenFor(role, { personId }), ids);
  const committee = (role: Role) => createReportsClient(application.handle, tokenFor(role), ids);
  return { staff, member: committee('member'), chair: committee('chair') };
}

describe('the complaints and reports screen through its client', () => {
  it('an inspector\'s complaint reaches the member, who assigns and escalates it; the Chair decides it', async () => {
    const { staff, member, chair } = await setUp();
    await staff('inspector').fileComplaint('attendant-1', 'Kept the cash of two tickets');

    const [filed] = await member.complaints('open');
    expect(filed).toMatchObject({ kind: 'staff complaint', aboutPersonId: 'attendant-1', state: 'filed', handledBy: 'member', siteId: 'site-1' });
    if (filed === undefined) throw new Error('no complaint listed');
    expect(await member.assignComplaint(filed.caseId, 'inspector-2')).toMatchObject({ state: 'assigned', assignedTo: 'inspector-2' });
    expect(await member.escalateComplaint(filed.caseId, 'The attendant is my cousin')).toMatchObject({ handledBy: 'chair' });
    expect(await chair.decideComplaint(filed.caseId, 'upheld', 'The deposit receipts show the gap')).toMatchObject({ state: 'upheld', decisionReason: 'The deposit receipts show the gap' });
    expect(await chair.complaints('open')).toEqual([]);
    expect((await chair.complaints('decided')).map((line) => line.caseId)).toEqual([filed.caseId]);
  });

  it('a road block reported by the attendant and confirmed by an inspector is listed and cleared; inspection and mismatch reports are listed', async () => {
    const { staff, member } = await setUp();
    const reportId = await staff('attendant').reportRoadBlock('site-1', 'A truck is parked across the entrance');
    expect((await staff('attendant').roadBlockReports({ siteId: 'site-1' })).map((line) => [line.reportId, line.state])).toEqual([[reportId, 'reported']]);
    await staff('inspector').confirmRoadBlock(reportId);
    expect(await member.roadBlocks({ districtId: 'district-1' }, 'confirmed')).toMatchObject([{ reportId, state: 'confirmed', by: 'attendant-1' }]);
    expect(await member.clearRoadBlock(reportId, 'The truck was towed')).toMatchObject({ reportId, state: 'cleared' });

    await staff('inspector').fileInspectionReport('site-1', 'Price board missing on the north side');
    expect(await member.inspectionReports({ zoneId: 'zone-1' })).toMatchObject([{ siteId: 'site-1', by: 'inspector-1', text: 'Price board missing on the north side' }]);

    const mismatchId = await staff('inspector').reportMismatch('site-1', { kind: 'car without ticket', plate: 'ABC 123' }, 'No ticket, attendant took cash');
    expect(await member.mismatchReports({ siteId: 'site-1' })).toMatchObject([{ reportId: mismatchId, kind: 'car without ticket', inspectorRef: 'inspector-1', text: 'No ticket, attendant took cash' }]);
  });

  it('reads the refused scans, the site ranking and an attendant\'s rating as the server counts them', async () => {
    const { member, chair } = await setUp();
    expect(await member.refusedScans({ districtId: 'district-1' })).toEqual({ day: '2026-12-01', sites: [] });
    expect(await member.siteRanking('district-1')).toEqual({ month: '2026-12', sites: [{ rank: 1, siteId: 'site-1', label: '26 July Street', visits: 0, visitsPerSpace: null }] });
    expect(await chair.attendantRating('attendant-1')).toEqual({ attendantId: 'attendant-1', average: null, ratings: 0 });
  });
});
