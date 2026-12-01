import type { FreeSpaceBand } from '@5osh-hatgebak/shared-client/map/driver-map-api';
import type { PaymentStatus } from '@5osh-hatgebak/shared-client/scanning/ticket-scan-api';
import { labeller, type Language, type PillTone } from '../../ui';

/** The words and colours for what the server answered; the app shows the server's state, it never works one out. */
export function bandWord(band: FreeSpaceBand, language: Language): { text: string; tone: PillTone } {
  const label = labeller(language);
  return {
    free: { text: label('Spaces available', 'أماكن متاحة'), tone: 'success' as const },
    few: { text: label('Few spaces', 'أماكن قليلة'), tone: 'warning' as const },
    full: { text: label('Full', 'ممتلئ'), tone: 'danger' as const },
    unknown: { text: label('Availability unknown', 'التوفر غير معروف'), tone: 'neutral' as const },
  }[band];
}

export function paymentWord(status: PaymentStatus, language: Language): { text: string; tone: PillTone } {
  const label = labeller(language);
  return {
    unpaid: { text: label('Unpaid', 'غير مدفوعة'), tone: 'warning' as const },
    paid: { text: label('Paid', 'مدفوعة'), tone: 'success' as const },
    disputed: { text: label('Disputed', 'متنازع عليها'), tone: 'accent' as const },
    waived: { text: label('Waived', 'معفاة'), tone: 'neutral' as const },
  }[status];
}
