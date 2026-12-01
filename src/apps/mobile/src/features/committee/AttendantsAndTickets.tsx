import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createApprovalsClient, type ApprovalsClient, type LicenceRequestKind } from '@5osh-hatgebak/shared-client/committee/approvals-client';
import {
  createAttendantsClient,
  DISPUTE_STATES,
  type AttendantLine,
  type AttendantsClient,
  type DisputeLine,
  type DisputeState,
  type ExpiringLicence,
  type WaiverReviewView,
} from '@5osh-hatgebak/shared-client/committee/attendants-client';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Field, labeller, Notice, Section, useActions } from './screen-kit';

/**
 * The committee's attendants and tickets screen (Karim's slice of the team work plan, screen 11): the attendants with
 * name, site and licence state, with a request to suspend, revoke or reinstate (the Chair approves it on the prices and
 * approvals screen; the Chair's own is applied at once); the licences about to expire in a district; a ticket waiver;
 * the drivers' disputes with the waive or uphold decision; and the Chair's monthly waiver review (ADR-30). The server
 * decides who may and what is valid (Rule A); the screen shows its answer.
 */
export function AttendantsAndTickets({ token, language }: ScreenProps) {
  const address = serverAddress();
  const clients = useMemo(
    () => (address ? { attendants: createAttendantsClient(fetchHandle(address), token), approvals: createApprovalsClient(fetchHandle(address), token) } : undefined),
    [address, token],
  );
  return clients ? <AttendantsScreen attendants={clients.attendants} approvals={clients.approvals} language={language} /> : <Text>Server address required.</Text>;
}

const LICENCE_ACTIONS: readonly { kind: LicenceRequestKind; en: string; ar: string; shownFor: AttendantLine['licenceState'] }[] = [
  { kind: 'licence suspension', en: 'Ask to suspend', ar: 'طلب إيقاف', shownFor: 'valid' },
  { kind: 'licence revocation', en: 'Ask to revoke', ar: 'طلب إلغاء', shownFor: 'valid' },
  { kind: 'licence revocation', en: 'Ask to revoke', ar: 'طلب إلغاء', shownFor: 'suspended' },
  { kind: 'licence reinstatement', en: 'Ask to reinstate (new licence)', ar: 'طلب إعادة (رخصة جديدة)', shownFor: 'revoked' },
];

function AttendantsScreen({ attendants, approvals, language }: { attendants: AttendantsClient; approvals: ApprovalsClient; language: ScreenProps['language'] }) {
  const label = labeller(language);
  const { busy, notice, run } = useActions();
  const [staff, setStaff] = useState<readonly AttendantLine[]>();
  const [licenceReasons, setLicenceReasons] = useState<Readonly<Record<string, string>>>({});
  const [expiryDistrict, setExpiryDistrict] = useState('');
  const [expiring, setExpiring] = useState<readonly ExpiringLicence[]>();
  const [waiverTicket, setWaiverTicket] = useState('');
  const [waiverReason, setWaiverReason] = useState('');
  const [disputeState, setDisputeState] = useState<DisputeState>('open');
  const [disputes, setDisputes] = useState<readonly DisputeLine[]>();
  const [decisionReasons, setDecisionReasons] = useState<Readonly<Record<string, string>>>({});
  const [reviewMonth, setReviewMonth] = useState('');
  const [review, setReview] = useState<WaiverReviewView>();

  const field = (name: string, value: string, change: (text: string) => void) => <Field name={name} value={value} onChange={change} editable={!busy} />;
  const action = (name: string, work: () => Promise<string | void>) => <Button label={name} disabled={busy} onPress={() => void run(work)} />;
  const licenceStateName = (state: AttendantLine['licenceState']) =>
    ({ valid: label('valid', 'سارية'), suspended: label('suspended', 'موقوفة'), revoked: label('revoked', 'ملغاة') })[state];
  const disputeStateName = (state: DisputeState) => ({ open: label('Waiting', 'في الانتظار'), waived: label('Waived', 'أُعفي'), upheld: label('Upheld', 'أُيِّد') })[state];
  const showDisputes = async (state: DisputeState) => {
    setDisputeState(state);
    setDisputes(await attendants.disputes(state));
  };

  return (
    <>
      <Notice text={notice} />

      <Section title={label('Attendants', 'السايس')} />
      <Text>{label('Showing names is recorded in the audit log.', 'عرض الأسماء يُسجَّل في سجل المراجعة.')}</Text>
      {action(label('Show the attendants', 'اعرض السايس'), async () => setStaff(await attendants.attendants()))}
      {staff?.length === 0 && <Text>{label('No licensed attendants to show.', 'لا يوجد سايس مرخّص لعرضه.')}</Text>}
      {staff?.map((attendant) => (
        <View key={attendant.attendantId} style={{ gap: 6, borderTopWidth: 1, borderColor: '#d5ddd9', paddingTop: 8 }}>
          <Text style={{ fontWeight: '600' }}>{attendant.name ?? label('(name erased)', '(الاسم محذوف)')} · {attendant.siteId ?? label('no site', 'بلا موقف')}</Text>
          <Text>{label('Licence', 'الرخصة')} {attendant.licenceId}: {licenceStateName(attendant.licenceState)}</Text>
          {LICENCE_ACTIONS.some((each) => each.shownFor === attendant.licenceState) && (
            <Field
              name={label('Reason for the request', 'سبب الطلب')}
              value={licenceReasons[attendant.licenceId] ?? ''}
              onChange={(text) => setLicenceReasons({ ...licenceReasons, [attendant.licenceId]: text })}
              editable={!busy}
            />
          )}
          {LICENCE_ACTIONS.filter((each) => each.shownFor === attendant.licenceState).map((each) => (
            <Button
              key={each.kind}
              label={label(each.en, each.ar)}
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const sent = await approvals.requestLicenceChange(each.kind, attendant.licenceId, licenceReasons[attendant.licenceId] ?? '');
                  if (sent.state === 'approved') {
                    setStaff(await attendants.attendants());
                    return label('Approved and applied now (the Chair acted directly).', 'تمت الموافقة والتطبيق الآن (قرار مباشر من الرئيس).');
                  }
                  return label('Sent. It waits for the Chair on the prices and approvals screen.', 'أُرسل الطلب وينتظر الرئيس في شاشة الأسعار والموافقات.');
                })
              }
            />
          ))}
        </View>
      ))}

      <Section title={label('Licences about to expire', 'رخص قاربت على الانتهاء')} />
      {field(label('District id', 'رقم المنطقة'), expiryDistrict, setExpiryDistrict)}
      {action(label('Show expiring licences', 'اعرض الرخص'), async () => setExpiring(await attendants.expiringLicences(expiryDistrict.trim())))}
      {expiring?.length === 0 && <Text>{label('None in this district.', 'لا يوجد في هذه المنطقة.')}</Text>}
      {expiring?.map((flag) => (
        <Text key={flag.licenceId}>
          {new Date(flag.expiresAt).toLocaleDateString(language)} · {label('licence', 'الرخصة')} {flag.licenceId} · {label('attendant', 'السايس')} {flag.attendantId}{flag.siteId ? ` · ${flag.siteId}` : ''}
        </Text>
      ))}

      <Section title={label('Waive a ticket', 'إعفاء تذكرة')} />
      <Text>{label('Unpaid or disputed tickets only; a paid ticket is a payment correction.', 'التذاكر غير المدفوعة أو المتنازع عليها فقط؛ التذكرة المدفوعة تحتاج تصحيح دفع.')}</Text>
      {field(label('Ticket id', 'رقم التذكرة'), waiverTicket, setWaiverTicket)}
      {field(label('Reason', 'السبب'), waiverReason, setWaiverReason)}
      {action(label('Waive it', 'أعفِ التذكرة'), async () => {
        await attendants.waiveTicket(waiverTicket.trim(), waiverReason);
        setWaiverReason('');
        return label('The ticket is waived. Nothing is owed.', 'تم الإعفاء. لا يوجد مبلغ مستحق.');
      })}

      <Section title={label('Disputes', 'الاعتراضات')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {DISPUTE_STATES.map((state) => (
          <Button key={state} label={`${disputeState === state && disputes ? '✓ ' : ''}${disputeStateName(state)}`} disabled={busy} onPress={() => void run(() => showDisputes(state))} />
        ))}
      </View>
      {disputes?.length === 0 && <Text>{label('No disputes.', 'لا توجد اعتراضات.')}</Text>}
      {disputes?.map((dispute) => (
        <View key={dispute.ticketId} style={{ gap: 6, borderTopWidth: 1, borderColor: '#d5ddd9', paddingTop: 8 }}>
          <Text style={{ fontWeight: '600' }}>{label('Ticket', 'تذكرة')} {dispute.ticketId} · {dispute.siteId}</Text>
          <Text>{label('Driver says', 'يقول السائق')}: {dispute.reason} · {new Date(dispute.disputedAt).toLocaleString(language)}</Text>
          {dispute.decidedBy && <Text>{disputeStateName(dispute.state)} {label('by', 'بواسطة')} {dispute.decidedBy} · {dispute.decisionReason}</Text>}
          {dispute.state === 'open' && (
            <>
              <Field
                name={label('Reason for the decision', 'سبب القرار')}
                value={decisionReasons[dispute.ticketId] ?? ''}
                onChange={(text) => setDecisionReasons({ ...decisionReasons, [dispute.ticketId]: text })}
                editable={!busy}
              />
              {action(label('Waive (driver is right)', 'إعفاء (السائق محق)'), async () => {
                await attendants.decideDispute(dispute.ticketId, 'waive', decisionReasons[dispute.ticketId] ?? '');
                await showDisputes(disputeState);
                return label('Waived. It counts in your monthly waivers.', 'تم الإعفاء، ويُحتسب ضمن إعفاءاتك الشهرية.');
              })}
              {action(label('Uphold (driver must pay)', 'تأييد (على السائق الدفع)'), async () => {
                await attendants.decideDispute(dispute.ticketId, 'uphold', decisionReasons[dispute.ticketId] ?? '');
                await showDisputes(disputeState);
                return label('Upheld. The ticket is unpaid again.', 'تم التأييد، والتذكرة غير مدفوعة مجددًا.');
              })}
            </>
          )}
        </View>
      ))}

      <Section title={label('Waiver review (the Chair)', 'مراجعة الإعفاءات (الرئيس)')} />
      {field(label('Month (YYYY-MM, blank for this month)', 'الشهر (YYYY-MM، فارغ للشهر الحالي)'), reviewMonth, setReviewMonth)}
      {action(label('Show members to review', 'اعرض الأعضاء للمراجعة'), async () => setReview(await attendants.waiverReviews(reviewMonth.trim() === '' ? undefined : reviewMonth.trim())))}
      {review && review.reviews.length === 0 && (
        <Text>{label(`No member waived more than ${review.threshold} tickets in ${review.month}.`, `لم يُعفِ أي عضو أكثر من ${review.threshold} تذاكر في ${review.month}.`)}</Text>
      )}
      {review?.reviews.map((member) => (
        <View key={member.memberId} style={{ gap: 4, borderTopWidth: 1, borderColor: '#d5ddd9', paddingTop: 8 }}>
          <Text style={{ fontWeight: '600' }}>{member.memberId}: {member.waiverCount} {label('waivers', 'إعفاءات')}</Text>
          {member.waivers.map((waiver) => (
            <Text key={waiver.ticketId}>
              • {new Date(waiver.waivedAt).toLocaleDateString(language)} · {waiver.ticketId} · {waiver.reason}{waiver.throughDispute ? ` (${label('dispute', 'اعتراض')})` : ''}
            </Text>
          ))}
        </View>
      ))}
    </>
  );
}
