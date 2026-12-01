import type { Clock } from '../../shared/clock';
import type { DistrictId, SiteId } from '../../shared/identifiers';
import type { TableAccess } from '../../shared/unit-of-work';
import type { TicketStore } from '../parking-and-prices/ticketing/index';
import { MisconductReportDesk } from './misconduct-reports';
import type { MessageDelivery, Notifier } from './notifications';
import { createNotifier } from './notifier';
import { TablePhotoEvidence, type PhotoEvidence } from './photos';
import { RatingDesk } from './ratings';

/**
 * Messages & Complaints as composed: the driver-facing part (misconduct reports with a photo, ratings, notifications)
 * built for the driver app of the team work plan (ADR-27). The ports and interfaces of the staff side
 * (`complaints-inspections-ratings.ts`, `evidence.ts`, `notifications.ts`) stay as the module's owner declared them.
 */
export interface MessagesAndComplaints {
  readonly misconductReports: MisconductReportDesk;
  readonly ratings: RatingDesk;
  readonly photos: PhotoEvidence;
  /** Reacts to the closed and paid events in the outbox job; the composition root registers it as a subscriber. */
  readonly notifier: Notifier;
}

export interface MessagesAndComplaintsDependencies {
  /** The committed tables (ADR-13): the notifier reads and writes outside any request. */
  readonly database: TableAccess;
  readonly tickets: Pick<TicketStore, 'findById'>;
  readonly districtOfSite: (siteId: SiteId) => Promise<DistrictId | undefined>;
  readonly delivery: MessageDelivery;
  readonly clock: Clock;
}

export function createMessagesAndComplaints({ database, tickets, districtOfSite, delivery, clock }: MessagesAndComplaintsDependencies): MessagesAndComplaints {
  const photos = new TablePhotoEvidence(clock);
  return {
    misconductReports: new MisconductReportDesk({ tickets, photos, districtOfSite, clock }),
    ratings: new RatingDesk({ tickets, clock }),
    photos,
    notifier: createNotifier({ database, tickets, delivery, clock }),
  };
}

export { messagesOperations, type MessagesOperationsDependencies } from './operations';
export { MisconductReportDesk, MAXIMUM_REPORT_TEXT_LENGTH, type MisconductReport, type MisconductReportRefusal, type FileMisconductReport } from './misconduct-reports';
export { RatingDesk, MINIMUM_STARS, MAXIMUM_STARS, type Rating, type RatingRefusal, type RateTicket } from './ratings';
export { TablePhotoEvidence, PHOTO_CONTENT_TYPES, MAXIMUM_PHOTO_BYTES, type PhotoEvidence, type PhotoRefusal, type StoredPhoto } from './photos';
export { createNotifier, messagesTo, RecordingMessageDelivery, NOTIFIER_NAME, type StoredMessage } from './notifier';
export { MISCONDUCT_REPORTS_TABLE, RATINGS_TABLE, MESSAGES_TABLE, PHOTOS_TABLE } from './tables';
export type { Message, MessageDelivery, Notifier } from './notifications';
