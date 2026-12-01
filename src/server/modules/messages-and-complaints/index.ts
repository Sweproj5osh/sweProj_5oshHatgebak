import type { Clock } from '../../shared/clock';
import type { DistrictId, SiteId } from '../../shared/identifiers';
import type { TableAccess } from '../../shared/unit-of-work';
import type { Authorization, PersonalData } from '../identity-and-registry/accounts-and-access-control/index';
import type { SiteRegistry } from '../identity-and-registry/sites-and-areas/index';
import type { TicketStore } from '../parking-and-prices/ticketing/index';
import { ComplaintDesk } from './complaints';
import { InspectionDesk } from './inspections';
import { MismatchDesk } from './mismatch-reports';
import { MisconductReportDesk } from './misconduct-reports';
import type { MessageDelivery, Notifier } from './notifications';
import { createNotifier } from './notifier';
import { TablePhotoEvidence, type PhotoEvidence } from './photos';
import { RatingDesk } from './ratings';

/**
 * Messages & Complaints as composed (Marcelino's slice of the team work plan, ADR-27): the driver's misconduct reports,
 * ratings, photos and notifications (ADR-29), and the staff side: complaints up the hierarchy with assignment,
 * escalation and decision, inspection reports, road blocks, and mismatch reports (ADR-32). May fail: nothing in the
 * must-stay-on set calls it (Rule D); it calls Sites & Areas to place a confirmed road block in the same unit of work.
 */
export interface MessagesAndComplaints {
  readonly misconductReports: MisconductReportDesk;
  readonly ratings: RatingDesk;
  readonly photos: PhotoEvidence;
  /** Reacts to the closed, paid, deposit-confirmed and awaiting-the-Chair events in the outbox job; the composition root registers it. */
  readonly notifier: Notifier;
  readonly complaints: ComplaintDesk;
  readonly inspections: InspectionDesk;
  readonly mismatches: MismatchDesk;
}

export interface MessagesAndComplaintsDependencies {
  /** The committed tables (ADR-13): the notifier reads and writes outside any request. */
  readonly database: TableAccess;
  readonly tickets: Pick<TicketStore, 'findById' | 'listOpenAt'>;
  readonly districtOfSite: (siteId: SiteId) => Promise<DistrictId | undefined>;
  /** Lino's scope ladder, posts and the live Chairs. */
  readonly authorization: Pick<Authorization, 'may' | 'postOf' | 'activeChairs'>;
  /** Lino's site registry: where a site or zone lies, and the road block a confirmation places. */
  readonly sites: Pick<SiteRegistry, 'locateSite' | 'locateZone' | 'markRoadBlocked' | 'clearRoadBlock' | 'roadBlockOf'>;
  /** Lino's personal-data store: a plate an inspector names becomes a car reference (Rule F). */
  readonly cars: Pick<PersonalData, 'findOrCreateCarByPlate'>;
  readonly delivery: MessageDelivery;
  readonly clock: Clock;
}

export function createMessagesAndComplaints(dependencies: MessagesAndComplaintsDependencies): MessagesAndComplaints {
  const { database, tickets, districtOfSite, authorization, sites, cars, delivery, clock } = dependencies;
  const photos = new TablePhotoEvidence(clock);
  return {
    misconductReports: new MisconductReportDesk({ tickets, photos, districtOfSite, clock }),
    ratings: new RatingDesk({ tickets, clock }),
    photos,
    notifier: createNotifier({ database, tickets, delivery, chairs: () => authorization.activeChairs(), clock }),
    complaints: new ComplaintDesk({ authorization, places: sites, photos, clock }),
    inspections: new InspectionDesk({ authorization, places: sites, roadBlocks: sites, photos, clock }),
    mismatches: new MismatchDesk({ authorization, places: sites, cars, tickets, photos, clock }),
  };
}

export { messagesOperations, type MessagesOperationsDependencies } from './operations';
export { MisconductReportDesk, MAXIMUM_REPORT_TEXT_LENGTH, type MisconductReport, type MisconductReportRefusal, type FileMisconductReport } from './misconduct-reports';
export { RatingDesk, MINIMUM_STARS, MAXIMUM_STARS, type Rating, type RatingRefusal, type RateTicket } from './ratings';
export { TablePhotoEvidence, PHOTO_CONTENT_TYPES, MAXIMUM_PHOTO_BYTES, type PhotoEvidence, type PhotoRefusal, type StoredPhoto } from './photos';
export { createNotifier, messagesTo, RecordingMessageDelivery, NOTIFIER_NAME, type StoredMessage } from './notifier';
export {
  ComplaintDesk,
  type ComplaintCase,
  type FileComplaint,
  type FileComplaintRefusal,
  type HandleComplaintRefusal,
  type InboxView,
  type StaffComplaint,
} from './complaints';
export type { CaseHandling, ComplaintDecision, ComplaintState, HandlingLevel } from './case-handling';
export { InspectionDesk, type InspectionRefusal, type InspectionReport, type RoadBlockRefusal, type RoadBlockReport, type RoadBlockState } from './inspections';
export { MismatchDesk, type MismatchKind, type MismatchRefusal, type MismatchReport } from './mismatch-reports';
export {
  COMPLAINTS_TABLE,
  INSPECTION_REPORTS_TABLE,
  MESSAGES_TABLE,
  MISCONDUCT_REPORTS_TABLE,
  MISMATCH_REPORTS_TABLE,
  PHOTOS_TABLE,
  RATINGS_TABLE,
  ROAD_BLOCK_REPORTS_TABLE,
} from './tables';
export type { Message, MessageDelivery, Notifier } from './notifications';
