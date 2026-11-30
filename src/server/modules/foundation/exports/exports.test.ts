import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { readRequest, testApplication, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { AUDIT_LOG_COLUMNS, CSV_CONTENT_TYPE, OCCUPANCY_COLUMNS } from './index';

const START = new Date('2026-11-30T08:30:00Z');
const HOUR = 60 * 60 * 1000;

describe('exports as comma-separated values', () => {
  it('gives the Chair the audit log as a file with one row per entry, in the stored column order', async () => {
    const application = testApplication();
    await application.handle(writeRequest('/tickets', 'driver', 'open-request-1', { siteId: 'site-1', carRef: 'car-1', entryCode: 'entry-site-1' }));

    const response = await application.handle(readRequest('/audit-log/export.csv', tokenFor('chair')));

    expect(response.status).toBe(200);
    expect(response.contentType).toBe(CSV_CONTENT_TYPE);
    const [header, firstRow, ...rest] = String(response.body).split('\r\n');
    expect(header).toBe(AUDIT_LOG_COLUMNS.join(','));
    expect(firstRow).toContain('ticketing.openTicket');
    expect(firstRow).toContain('driver-1');
    expect(firstRow).toContain('open-request-1');
    expect(rest).toEqual(['']);
    console.log(`CSV export report: ${AUDIT_LOG_COLUMNS.length} audit columns, 1 row`);
  });

  it('refuses the audit-log file to an attendant, who may read the log but not download it', async () => {
    const application = testApplication();
    const response = await application.handle(readRequest('/audit-log/export.csv', tokenFor('attendant')));
    expect(response.status).toBe(403);
  });

  it("gives a member a site's hourly occupancy as a file, oldest hour first", async () => {
    const clock = new FixedClock(START);
    const application = testApplication({ clock });
    await application.runDueJobs();
    await application.handle(writeRequest('/tickets', 'driver', 'open-request-1', { siteId: 'site-1', carRef: 'car-1', entryCode: 'entry-site-1' }));
    clock.advanceByMilliseconds(HOUR);
    await application.runDueJobs();
    await application.handle(writeRequest('/tickets', 'driver', 'open-request-2', { siteId: 'site-1', carRef: 'car-2', entryCode: 'entry-site-1' }));
    clock.advanceByMilliseconds(HOUR);
    await application.runDueJobs();

    const response = await application.handle(readRequest('GET /sites/:siteId/occupancy/export.csv', tokenFor('member'), { siteId: 'site-1' }));

    expect(response.status).toBe(200);
    expect(response.body).toBe(
      `${OCCUPANCY_COLUMNS.join(',')}\r\nsite-1,2026-11-30T09:00:00.000Z,1,5\r\nsite-1,2026-11-30T10:00:00.000Z,2,5\r\n`,
    );
  });
});
