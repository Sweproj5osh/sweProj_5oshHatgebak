/**
 * Seeds a development server running in prototype mode (ADR-34) with what a presentation needs: a district, a zone, three
 * downtown Cairo sites with prices, an attendant (licensed and posted to a site) and an inspector (posted to the zone).
 * Every write goes through the server's entry point as the first Chair, so each leaves its audit entry like any other
 * write; nothing is written to the database directly. A server that already has a site is left as it is.
 *
 * Run with the server started (`npm start`, with PROTOTYPE_MODE=true and BOOTSTRAP_CHAIR_PHONE set in `.env`):
 *   npm run seed:prototype
 * The local authority that signed the server's certificate is read from ~/.sayes-tls/ca.pem (docs/setup/https.md), or
 * from the file named by PROTOTYPE_CA_FILE.
 */
import { existsSync, readFileSync } from 'node:fs';
import { request } from 'node:https';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createApprovalsClient } from '../src/apps/shared-client/committee/approvals-client';
import { createSitesClient, type MapPoint } from '../src/apps/shared-client/committee/sites-client';
import { fetchHandle, type FetchLike } from '../src/apps/shared-client/fetch-handle';
import { randomRequestId } from '../src/apps/shared-client/request-id';
import { requiredString } from '../src/apps/shared-client/server-answer';
import { ServerCall } from '../src/apps/shared-client/server-call';
import { DRIVER_REQUEST_CODE_PATH } from '../src/apps/shared-client/sign-in/driver-auth-routes';

const ATTENDANT = { phone: '01000000002', name: 'Mahmoud Saeed' };
const INSPECTOR = { phone: '01000000003', name: 'Nour Hamdy' };
const DRIVER_PHONE = '01000000004';
const SITES = [
  { label: 'Qasr El Nil St.', centre: { latitude: 30.0478, longitude: 31.2386 }, spaces: 20, prices: { firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 40 } },
  { label: 'Talaat Harb St.', centre: { latitude: 30.0497, longitude: 31.2412 }, spaces: 12, prices: { firstHourFee: 15, eachLaterHourFee: 10, dailyCap: 60 } },
  { label: 'Sherif St.', centre: { latitude: 30.0508, longitude: 31.2436 }, spaces: 8, prices: { firstHourFee: 8, eachLaterHourFee: 4, dailyCap: 30 } },
] as const;
/** The point to set as the simulator's location: the middle of the three sites. */
const MAP_POINT = '30.0494,31.2411';

function square(centre: MapPoint): readonly MapPoint[] {
  const half = 0.00015;
  return [
    { latitude: centre.latitude - half, longitude: centre.longitude - half },
    { latitude: centre.latitude - half, longitude: centre.longitude + half },
    { latitude: centre.latitude + half, longitude: centre.longitude + half },
    { latitude: centre.latitude + half, longitude: centre.longitude - half },
  ];
}

/** Node's fetch does not know the local authority, so the requests go through node:https with it. */
function trustingLocalAuthority(): FetchLike | undefined {
  const file = process.env['PROTOTYPE_CA_FILE'] ?? join(homedir(), '.sayes-tls', 'ca.pem');
  if (!existsSync(file)) return undefined;
  const ca = readFileSync(file);
  return (url, init) =>
    new Promise((resolve, reject) => {
      const outgoing = request(url, { method: init.method, headers: init.headers, ca }, (answer) => {
        const chunks: Buffer[] = [];
        answer.on('data', (chunk: Buffer) => chunks.push(chunk));
        answer.on('end', () => resolve({ status: answer.statusCode ?? 0, text: async () => Buffer.concat(chunks).toString('utf8') }));
        answer.on('error', reject);
      });
      outgoing.on('error', reject);
      if (init.body !== undefined) outgoing.write(init.body);
      outgoing.end();
    });
}

async function main(): Promise<void> {
  const chairPhone = process.env['BOOTSTRAP_CHAIR_PHONE'];
  if (chairPhone === undefined || chairPhone.trim() === '') {
    throw new Error('Set BOOTSTRAP_CHAIR_PHONE (and BOOTSTRAP_CHAIR_NAME) in .env and start the server once, so the first Chair exists.');
  }
  const address = process.env['PROTOTYPE_SERVER_URL'] ?? `https://localhost:${process.env['PORT'] ?? '3000'}`;
  const send = trustingLocalAuthority();
  const handle = send === undefined ? fetchHandle(address) : fetchHandle(address, send);

  const anonymous = new ServerCall({ handle });
  await anonymous.write(DRIVER_REQUEST_CODE_PATH, randomRequestId(), { phone: chairPhone });
  const session = await anonymous.write('/committee-sessions', randomRequestId(), { phone: chairPhone, code: '', password: '' });
  const token = requiredString(session, 'token');
  const server = new ServerCall({ handle, token: () => token });
  const sites = createSitesClient(handle, token);
  const approvals = createApprovalsClient(handle, token);

  const existing = await sites.zones();
  if (existing.some((zone) => zone.sites.length > 0)) {
    console.log('The server already has sites; nothing was created.');
    for (const zone of existing) for (const site of zone.sites) console.log(`  ${site.label}  (site ${site.siteId}, zone ${zone.zoneId})`);
    return;
  }

  const districtId = await sites.createDistrict('Downtown Cairo');
  const zoneId = await sites.createZone(districtId, 'Downtown');
  const siteIds: string[] = [];
  for (const site of SITES) {
    const siteId = await sites.createSite(zoneId, site.label, square(site.centre), site.spaces);
    await sites.setOpeningHours(siteId, 'daily 00:00-24:00');
    await approvals.requestPriceChange(siteId, site.prices, 'Sample price for the prototype presentation');
    siteIds.push(siteId);
  }

  const attendantId = requiredString(await server.write('/people', randomRequestId(), { role: 'attendant', phone: ATTENDANT.phone, displayName: ATTENDANT.name }), 'personId');
  await server.write('/attendant-assignments', randomRequestId(), { attendantId, siteId: siteIds[0], shiftId: 'morning' });
  await server.write('/licences', randomRequestId(), { attendantId });
  const inspectorId = requiredString(await server.write('/people', randomRequestId(), { role: 'inspector', phone: INSPECTOR.phone, displayName: INSPECTOR.name }), 'personId');
  await server.write('/inspector-assignments/:inspectorId', randomRequestId(), { inspectorId, zoneId }, 'PUT');
  const badgeCode = requiredString(await server.read('/attendants/:attendantId/badge-code', { attendantId }), 'badgeCode');

  console.log('Prototype data created through the server, as the first Chair:');
  console.log(`  District ${districtId}, zone ${zoneId}`);
  SITES.forEach((site, index) => console.log(`  ${site.label}: site ${siteIds[index]}, ${site.spaces} spaces, first hour EGP ${site.prices.firstHourFee}`));
  console.log('Sign in on the simulator with any code (an empty one too) as:');
  console.log(`  Committee (the Chair)  ${chairPhone}  (leave the password empty)`);
  console.log(`  Attendant              ${ATTENDANT.phone}  (posted at ${SITES[0].label}; any text clocks in)`);
  console.log(`  Inspector              ${INSPECTOR.phone}  (zone reference ${zoneId})`);
  console.log(`  Driver                 ${DRIVER_PHONE} or any other Egyptian mobile number`);
  console.log(`Set the simulator's location near the sites: xcrun simctl location booted set ${MAP_POINT}`);
  console.log(`The attendant's badge code, to paste under Check a badge: ${badgeCode}`);
}

main().catch((error: unknown) => {
  console.error(`Seeding failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
