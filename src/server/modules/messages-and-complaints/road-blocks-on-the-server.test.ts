import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BOOTSTRAP_CHAIR_NAME_VARIABLE, BOOTSTRAP_CHAIR_PHONE_VARIABLE } from '../../composition/bootstrap';
import type { HttpRequest } from '../../http/http';
import { FixedClock } from '../../shared/clock';
import type { PersonId, Role } from '../../shared/identifiers';
import { composeTestServer, type ComposedApplication } from '../../test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../test-support/test-helpers';
import { signedSiteCodes } from '../identity-and-registry/sites-and-areas/index';
import type { RoadBlockReport } from './inspections';
import { ROAD_BLOCK_REPORTS_TABLE } from './tables';

/**
 * A confirmed road block on the server's own composition (`composeServer`, no stand-ins): ticketing asks the site
 * registry whether the site is open, so a driver's entry scan is refused while the block stands, and accepted again
 * once it is cleared (ADR-32). The block never reaches ticketing any other way (Rule D).
 */
const SITE_CODE_SECRET = 'road-block-site-code-secret-long-enough';
const NOW = new Date('2026-12-01T10:00:00Z');
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
];

function as(application: ComposedApplication, role: Role, personId: PersonId) {
  return async (endpoint: string, body: Record<string, unknown>) => {
    const request: HttpRequest = writeRequest(endpoint, role, randomUUID(), body);
    return application.handle({ ...request, headers: { ...request.headers, authorization: `Bearer ${tokenFor(role, { personId })}` } });
  };
}

describe('a road block on the server\'s own composition', () => {
  it('refuses a driver\'s entry scan as "site closed" while the confirmed block stands, and opens the ticket once it is cleared', async () => {
    const application = composeTestServer({ tokenSecret: TEST_TOKEN_SECRET, siteCodeSecret: SITE_CODE_SECRET, clock: new FixedClock(NOW) });
    const bootstrap = await application.bootstrapFirstChair({ [BOOTSTRAP_CHAIR_PHONE_VARIABLE]: '01099990001', [BOOTSTRAP_CHAIR_NAME_VARIABLE]: 'The Chair' });
    if (bootstrap.kind !== 'bootstrapped') throw new Error(`no Chair: ${JSON.stringify(bootstrap)}`);
    const chair = as(application, 'chair', bootstrap.chairId);
    const created = async (endpoint: string, body: Record<string, unknown>, field: string): Promise<string> => {
      const response = await chair(endpoint, body);
      const value = (response.body as Record<string, unknown>)[field];
      if (typeof value !== 'string') throw new Error(`${endpoint}: ${response.status} ${JSON.stringify(response.body)}`);
      return value;
    };
    const districtId = await created('/districts', { label: 'Zamalek' }, 'districtId');
    const zoneId = await created('/zones', { districtId, label: 'Zamalek zone 1' }, 'zoneId');
    const siteId = await created('/sites', { zoneId, label: '26 July Street', outline: OUTLINE, capacity: 3 }, 'siteId');
    expect((await chair('PUT /sites/:siteId/opening-hours', { siteId, hours: 'daily 00:00-24:00' })).status).toBeLessThan(300);

    const registered = await application.accounts.personalData.createPerson('self registration', 'driver', '01011112222', 'A driver');
    if (!registered.ok) throw new Error(registered.error);
    const driverId = registered.value;
    const car = await application.accounts.personalData.addCar(driverId, 'ABC123');
    if (!car.ok) throw new Error(car.error);
    const { entryCode } = signedSiteCodes(SITE_CODE_SECRET, siteId);
    const park = () => as(application, 'driver', driverId)('/tickets', { siteId, carRef: car.value, entryCode });

    const report: RoadBlockReport = {
      reportId: 'road-block-1',
      siteId,
      zoneId,
      districtId,
      reporterRef: 'attendant-at-the-site',
      text: 'A truck is parked across the entrance',
      reportedAt: NOW.toISOString(),
      state: 'reported',
    };
    await application.database.insert(ROAD_BLOCK_REPORTS_TABLE, report.reportId, report);
    expect((await chair('POST /road-block-reports/:reportId/confirmation', { reportId: report.reportId })).status).toBe(200);

    const refused = await park();
    expect([refused.status, (refused.body as { error: string }).error]).toEqual([409, 'site closed']);

    expect((await chair('POST /road-block-reports/:reportId/clearance', { reportId: report.reportId, reason: 'The truck was towed' })).status).toBe(200);
    expect((await park()).status).toBe(201);
  });
});
