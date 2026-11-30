import { refuse, respond, type ReadOperation, type WriteOperation } from '../../../shared/operation-contract';
import type { AccountsAndAccessControl, CarRefusal } from './index';
import { seedPerson } from './controller-support';

/** A driver saves a car; the audit entry keeps the car reference in place of the plate (P2). */
export function addCar(accounts: AccountsAndAccessControl): WriteOperation {
  return {
    kind: 'write',
    name: 'personalData.addCar',
    method: 'POST',
    path: '/cars',
    allowedRoles: ['driver'],
    bodySchema: { fields: { plate: 'string' } },
    audit: { replace: { plate: 'carRef' } },
    examples: { valid: { plate: 'ABC 123' }, invalid: {} },
    fixture: (database) => seedPerson(database, 'driver-1', 'driver', '+201022222222'),
    async handle({ actor, body }) {
      const added = await accounts.personalData.addCar(actor.personId, String(body['plate']));
      if (!added.ok) {
        return { response: refuse(CAR_REFUSAL_STATUS[added.error], added.error) };
      }
      return { response: respond(201, { carRef: added.value }), audit: { references: { carRef: added.value } } };
    },
  };
}

const CAR_REFUSAL_STATUS: Readonly<Record<CarRefusal, number>> = { 'not a driver': 403, 'invalid plate': 400 };

/**
 * An attendant opening an assisted ticket for a driver without a phone names the car by its plate (P15, P28 #32): the
 * car already saved under that plate, or a new car owned by a new walk-in driver, created inside this write's unit of
 * work. The answer carries the two references Ticketing takes; the audit entry keeps the car reference in place of the
 * plate (P2). Added for the attendant screens of the team work plan (ADR-27).
 */
export function findOrCreateWalkInCar(accounts: AccountsAndAccessControl): WriteOperation {
  return {
    kind: 'write',
    name: 'personalData.findOrCreateWalkInCar',
    method: 'POST',
    path: '/walk-in-cars',
    allowedRoles: ['attendant'],
    bodySchema: { fields: { plate: 'string' } },
    audit: { replace: { plate: 'carRef' } },
    examples: { valid: { plate: 'ABC 123' }, invalid: {} },
    async handle({ body, transaction }) {
      const found = await accounts.personalData.findOrCreateCarByPlate(transaction, String(body['plate']));
      if (!found.ok) {
        return { response: refuse(400, found.error) };
      }
      return { response: respond(201, found.value), audit: { references: { carRef: found.value.carRef }, subjectPersonIds: [found.value.driverRef] } };
    },
  };
}

/** A driver's own cars, for the driver's own screen: one's own data, so nothing for accountability to gain (P9). */
export function readOwnCars(accounts: AccountsAndAccessControl): ReadOperation {
  return {
    kind: 'read',
    name: 'personalData.ownCars',
    method: 'GET',
    path: '/cars',
    allowedRoles: ['driver'],
    scope: 'own',
    logged: false,
    async handle({ actor }) {
      return { response: respond(200, { cars: await accounts.personalData.ownCars(actor.personId) }) };
    },
  };
}

/**
 * An inspector's (or committee member's) plate look-up at a site in their scope (Rule F, P9): a logged read, so the
 * pipeline requires a request id and writes the one audit entry naming the reader, the car reference and the owner.
 */
export function lookUpPlate(accounts: AccountsAndAccessControl): ReadOperation {
  return {
    kind: 'read',
    name: 'personalData.lookUpPlate',
    method: 'GET',
    path: '/cars/:carRef/plate',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'staff-scoped',
    logged: true,
    audit: { touchesPersonalData: true },
    async handle({ actor, query }) {
      const served = await accounts.personalData.readPlate({
        carRef: query['carRef'] ?? '',
        siteId: query['siteId'] ?? '',
        reader: actor.personId,
        purpose: 'inspector look-up',
      });
      if (!served.ok) {
        return { response: refuse(served.error === 'refused' ? 403 : 404, served.error) };
      }
      const { plate, ownerRef, districtId } = served.value;
      return {
        response: respond(200, { plate }),
        audit: districtId === undefined ? { subjectPersonIds: [ownerRef] } : { subjectPersonIds: [ownerRef], districtId },
      };
    },
  };
}
