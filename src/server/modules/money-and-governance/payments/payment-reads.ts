import type { PersonId, SiteId, TicketId } from '../../../shared/identifiers';
import type { CashDue, PaymentMethod, PaymentReads, PaymentRecord } from './index';
import { toRecord } from './payment-ledger';
import type { PaymentStore, StoredPayment } from './ports';

/**
 * The reads of the payments table (tasks C8 and C16). They derive every figure from the rows each time (Rule G: no
 * stored total); a correction counts under the method of the payment it corrects, by its own recording moment.
 */
export class PaymentReadsService implements PaymentReads {
  constructor(private readonly store: PaymentStore) {}

  async paymentsForTicket(ticketId: TicketId): Promise<readonly PaymentRecord[]> {
    return (await this.store.forTicket(ticketId)).map(toRecord);
  }

  async cashDueForShift(attendantId: PersonId, siteId: SiteId, shiftDay: string): Promise<CashDue> {
    const rows = await this.store.cashOfShift(attendantId, siteId, shiftDay);
    return { attendantId, siteId, shiftDay, total: sumOf(rows), payments: rows.map(toRecord) };
  }

  cashTickedBetween(siteId: SiteId, from: Date, to: Date): Promise<number> {
    return this.sumBetween(siteId, from, to, 'cash');
  }

  paidInAppBetween(siteId: SiteId, from: Date, to: Date): Promise<number> {
    return this.sumBetween(siteId, from, to, 'app');
  }

  private async sumBetween(siteId: SiteId, from: Date, to: Date, method: Exclude<PaymentMethod, 'correction'>): Promise<number> {
    const rows = await this.store.atSite(siteId);
    const methodByPaymentId = new Map(rows.map((row) => [row.paymentId, row.method]));
    const counted = rows.filter((row) => row.state === 'paid' && within(row.settledAt ?? row.recordedAt, from, to) && countsAs(row, method, methodByPaymentId));
    return sumOf(counted);
  }
}

function countsAs(row: StoredPayment, method: PaymentMethod, methodByPaymentId: ReadonlyMap<string, PaymentMethod>): boolean {
  if (row.method === 'correction') {
    return row.correctsPaymentId !== undefined && methodByPaymentId.get(row.correctsPaymentId) === method;
  }
  return row.method === method;
}

function within(moment: string, from: Date, to: Date): boolean {
  const at = Date.parse(moment);
  return at >= from.getTime() && at < to.getTime();
}

function sumOf(rows: readonly StoredPayment[]): number {
  return rows.reduce((total, row) => total + row.amount, 0);
}
