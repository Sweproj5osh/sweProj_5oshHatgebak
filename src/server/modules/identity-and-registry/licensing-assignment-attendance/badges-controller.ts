import { refuse, respond, type ReadOperation } from '../../../shared/operation-contract';
import type { Authorization, PersonalData } from '../accounts-and-access-control/index';
import type { SiteRegistry } from '../sites-and-areas/index';
import type { LicensingAssignmentAttendance } from './index';
import { BadgeCodeSigner } from './domain/badge-code-signer';

/** The attendant's badge, as the driver who scans it and the committee who prints it see it (FR2.7). */
export interface BadgeOperationsDependencies {
  readonly licensing: LicensingAssignmentAttendance;
  readonly authorization: Authorization;
  readonly personalData: Pick<PersonalData, 'badgeNameOf'>;
  readonly siteRegistry: Pick<SiteRegistry, 'locateSite'>;
  readonly siteCodeSecret: string;
}

const BADGE_CODE_OPERATION = 'licences.badgeCode';

/**
 * GET /attendant-badges?code=…: what a scanned badge says, read live (FR2.7). Any signed-in person may scan a badge, as
 * anyone on the street may read the printed one; a forged code answers 400 and reveals nothing. "no licence" is a
 * valid answer: the badge is genuine but the person holds no licence (P23 #10).
 */
export function readBadge({ licensing, personalData, siteRegistry, siteCodeSecret }: BadgeOperationsDependencies): ReadOperation {
  const signer = new BadgeCodeSigner(siteCodeSecret);
  return {
    kind: 'read',
    name: 'licences.badge',
    method: 'GET',
    path: '/attendant-badges',
    allowedRoles: ['driver', 'attendant', 'inspector', 'member', 'chair'],
    scope: 'open',
    logged: false,
    async handle({ query }) {
      const verified = signer.verify(query['code'] ?? '');
      if (!verified.ok) {
        return { response: refuse(400, verified.error) };
      }
      const attendantId = verified.value;
      const siteId = await licensing.assignments.siteOf(attendantId);
      const place = siteId === undefined ? undefined : await siteRegistry.locateSite(siteId);
      return {
        response: respond(200, {
          attendantId,
          licenceState: (await licensing.licences.statusOf(attendantId)) ?? null,
          displayName: (await personalData.badgeNameOf(attendantId)) ?? null,
          siteId: siteId ?? null,
          zoneId: place?.zoneId ?? null,
          districtId: place?.districtId ?? null,
        }),
      };
    },
  };
}

/**
 * GET /attendants/:attendantId/badge-code: the text to print in the attendant's badge, for the committee of the
 * attendant's district or the Chair (staff-scoped twice, as the licence status is: the query's place and the attendant's own site).
 */
export function readBadgeCode({ licensing, authorization, siteCodeSecret }: BadgeOperationsDependencies): ReadOperation {
  const signer = new BadgeCodeSigner(siteCodeSecret);
  return {
    kind: 'read',
    name: BADGE_CODE_OPERATION,
    method: 'GET',
    path: '/attendants/:attendantId/badge-code',
    allowedRoles: ['member', 'chair'],
    scope: 'staff-scoped',
    async handle({ actor, query }) {
      const attendantId = query['attendantId'] ?? '';
      const attendantSiteId = await licensing.assignments.siteOf(attendantId);
      if (!(await authorization.may(actor.personId, BADGE_CODE_OPERATION, attendantSiteId === undefined ? {} : { siteId: attendantSiteId }))) {
        return { response: refuse(403, 'not allowed here') };
      }
      return { response: respond(200, { attendantId, badgeCode: signer.sign(attendantId) }) };
    },
  };
}
