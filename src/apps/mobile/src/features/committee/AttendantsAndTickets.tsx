import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { committeeError } from '@5osh-hatgebak/shared-client/committee/committee-client';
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
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Badge, Button, Choices, Empty, Field, labeller, List, Loading, moment, Notice, Page, Panel, Pill, Row, Section, shortRef, space, Text, useRun, type PillTone } from '../../ui';

/**
 * The committee's attendants and tickets screen (Karim's slice of the team work plan, screen 11): the attendants with
 * name, site and licence state, with a request to suspend, revoke or reinstate (the Chair approves it on the prices and
 * approvals screen; the Chair's own is applied at once); the licences about to expire in a district; a ticket waiver;
 * the drivers' disputes with the waive or uphold decision; and the Chair's monthly waiver review (ADR-30). The server
 * decides who may and what is valid (Rule A); the screen shows its answer.
 */
export function AttendantsAndTickets({ token, language, focused }: ScreenProps) {
  const address = serverAddress();
  const clients = useMemo(
    () => (address ? { attendants: createAttendantsClient(fetchHandle(address), token), approvals: createApprovalsClient(fetchHandle(address), token) } : undefined),
    [address, token],
  );
  return clients
    ? <AttendantsScreen attendants={clients.attendants} approvals={clients.approvals} language={language} focused={focused} />
    : <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
}

const LICENCE_ACTIONS: readonly { kind: LicenceRequestKind; en: string; ar: string; shownFor: AttendantLine['licenceState'] }[] = [
  { kind: 'licence suspension', en: 'Ask to suspend', ar: 'طلب إيقاف', shownFor: 'valid' },
  { kind: 'licence revocation', en: 'Ask to revoke', ar: 'طلب إلغاء', shownFor: 'valid' },
  { kind: 'licence revocation', en: 'Ask to revoke', ar: 'طلب إلغاء', shownFor: 'suspended' },
  { kind: 'licence reinstatement', en: 'Ask to reinstate (new licence)', ar: 'طلب إعادة (رخصة جديدة)', shownFor: 'revoked' },
];

type Part = 'attendants' | 'disputes' | 'waiver' | 'expiring' | 'review';

function AttendantsScreen({ attendants, approvals, language, focused }: { attendants: AttendantsClient; approvals: ApprovalsClient; language: ScreenProps['language']; focused: boolean }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(committeeError);
  const [part, setPart] = useState<Part>('disputes');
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

  const licenceStateName = (state: AttendantLine['licenceState']) =>
    ({ valid: label('Valid', 'سارية'), suspended: label('Suspended', 'موقوفة'), revoked: label('Revoked', 'ملغاة') })[state];
  const licenceTone = (state: AttendantLine['licenceState']): PillTone => ({ valid: 'success' as const, suspended: 'warning' as const, revoked: 'danger' as const })[state];
  const disputeStateName = (state: DisputeState) => ({ open: label('Waiting', 'في الانتظار'), waived: label('Waived', 'أُعفي'), upheld: label('Upheld', 'أُيِّد') })[state];
  const showDisputes = async (state: DisputeState) => {
    setDisputeState(state);
    setDisputes(await attendants.disputes(state));
  };

  useEffect(() => {
    if (focused && part === 'disputes') void run(() => showDisputes(disputeState));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the disputes are read again each time they come into view
  }, [focused, part]);

  return (
    <Page>
      <Choices value={part} onChange={next => { setPart(next); setNotice(undefined); }} options={[
        { value: 'disputes', label: label('Disputes', 'الاعتراضات'), icon: 'chatbubbles-outline' },
        { value: 'attendants', label: label('Attendants', 'السايس'), icon: 'person-outline' },
        { value: 'waiver', label: label('Waive a ticket', 'إعفاء تذكرة'), icon: 'ticket-outline' },
        { value: 'expiring', label: label('Expiring licences', 'رخص تنتهي'), icon: 'calendar-outline' },
        { value: 'review', label: label('Waiver review', 'مراجعة الإعفاءات'), icon: 'document-text-outline' },
      ]} />
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />

      {part === 'attendants' && (
        <Section hint={label('Showing names is recorded in the audit log.', 'عرض الأسماء يُسجَّل في سجل المراجعة.')}>
          <Button kind="secondary" icon="people-outline" busy={busy && staff === undefined} disabled={busy} label={label('Show the attendants', 'اعرض السايس')} onPress={() => void run(async () => setStaff(await attendants.attendants()))} />
          {staff?.length === 0 && <Empty icon="person-outline" title={label('No licensed attendants to show.', 'لا يوجد سايس مرخّص لعرضه.')} />}
          {staff?.map(attendant => {
            const actions = LICENCE_ACTIONS.filter(each => each.shownFor === attendant.licenceState);
            return (
              <Panel key={attendant.attendantId}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <Badge icon="person-outline" />
                  <View style={{ flex: 1 }}>
                    <Text variant="heading">{attendant.name ?? label('(name erased)', '(الاسم محذوف)')}</Text>
                    <Text variant="caption" tone="muted">{attendant.siteId ? `${label('Site', 'الموقف')} ${shortRef(attendant.siteId)}` : label('No site', 'بلا موقف')}  ·  {label('Licence', 'الرخصة')} {shortRef(attendant.licenceId)}</Text>
                  </View>
                  <Pill label={licenceStateName(attendant.licenceState)} tone={licenceTone(attendant.licenceState)} />
                </View>
                {actions.length > 0 && (
                  <>
                    <Field label={label('Reason for the request', 'سبب الطلب')} value={licenceReasons[attendant.licenceId] ?? ''} editable={!busy} autoCapitalize="sentences"
                      onChangeText={text => setLicenceReasons({ ...licenceReasons, [attendant.licenceId]: text })} />
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      {actions.map(each => (
                        <Button key={each.kind} kind="secondary" compact label={label(each.en, each.ar)} disabled={busy} onPress={() => void run(async () => {
                          const sent = await approvals.requestLicenceChange(each.kind, attendant.licenceId, licenceReasons[attendant.licenceId] ?? '');
                          if (sent.state === 'approved') {
                            setStaff(await attendants.attendants());
                            return label('Approved and applied now (the Chair acted directly).', 'تمت الموافقة والتطبيق الآن (قرار مباشر من الرئيس).');
                          }
                          return label('Sent. It waits for the Chair on the prices and approvals screen.', 'أُرسل الطلب وينتظر الرئيس في شاشة الأسعار والموافقات.');
                        })} />
                      ))}
                    </View>
                  </>
                )}
              </Panel>
            );
          })}
        </Section>
      )}

      {part === 'expiring' && (
        <Section>
          <Panel>
            <Field label={label('District id', 'رقم المنطقة')} value={expiryDistrict} onChangeText={setExpiryDistrict} editable={!busy} />
            <Button kind="secondary" icon="calendar-outline" disabled={busy} label={label('Show expiring licences', 'اعرض الرخص')} onPress={() => void run(async () => setExpiring(await attendants.expiringLicences(expiryDistrict.trim())))} />
          </Panel>
          {expiring?.length === 0 && <Empty icon="checkmark-circle-outline" title={label('None in this district.', 'لا يوجد في هذه المنطقة.')} />}
          {expiring && expiring.length > 0 && (
            <List>
              {expiring.map(flag => (
                <Row key={flag.licenceId} leading={<Badge icon="id-card-outline" tone="warning" />} title={`${label('Expires', 'تنتهي')} ${moment(flag.expiresAt, language, 'date')}`}
                  subtitle={`${label('Licence', 'الرخصة')} ${shortRef(flag.licenceId)}  ·  ${label('Attendant', 'السايس')} ${shortRef(flag.attendantId)}${flag.siteId ? `  ·  ${shortRef(flag.siteId)}` : ''}`} />
              ))}
            </List>
          )}
        </Section>
      )}

      {part === 'waiver' && (
        <Section hint={label('Unpaid or disputed tickets only; a paid ticket is a payment correction.', 'التذاكر غير المدفوعة أو المتنازع عليها فقط؛ التذكرة المدفوعة تحتاج تصحيح دفع.')}>
          <Panel>
            <Field label={label('Ticket id', 'رقم التذكرة')} value={waiverTicket} onChangeText={setWaiverTicket} editable={!busy} />
            <Field label={label('Reason', 'السبب')} value={waiverReason} onChangeText={setWaiverReason} editable={!busy} autoCapitalize="sentences" />
            <Button busy={busy} label={label('Waive it', 'أعفِ التذكرة')} onPress={() => void run(async () => {
              await attendants.waiveTicket(waiverTicket.trim(), waiverReason);
              setWaiverReason('');
              return label('The ticket is waived. Nothing is owed.', 'تم الإعفاء. لا يوجد مبلغ مستحق.');
            })} />
          </Panel>
        </Section>
      )}

      {part === 'disputes' && (
        <Section>
          <Choices disabled={busy} value={disputeState} onChange={state => void run(() => showDisputes(state))} options={DISPUTE_STATES.map(state => ({ value: state, label: disputeStateName(state) }))} />
          {disputes === undefined && busy && <Loading rows={2} />}
          {disputes?.length === 0 && <Empty icon="chatbubbles-outline" title={label('No disputes.', 'لا توجد اعتراضات.')} />}
          {disputes?.map(dispute => (
            <Panel key={dispute.ticketId}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <Text variant="heading">{label('Ticket', 'تذكرة')} {shortRef(dispute.ticketId)}</Text>
                  <Text variant="caption" tone="muted">{label('Site', 'الموقف')} {shortRef(dispute.siteId)}  ·  {moment(dispute.disputedAt, language)}</Text>
                </View>
                <Pill label={disputeStateName(dispute.state)} tone={dispute.state === 'open' ? 'warning' : 'neutral'} />
              </View>
              <Text>{label('Driver says', 'يقول السائق')}: {dispute.reason}</Text>
              {dispute.decidedBy && <Text variant="caption" tone="muted">{disputeStateName(dispute.state)} {label('by', 'بواسطة')} {shortRef(dispute.decidedBy)}: {dispute.decisionReason}</Text>}
              {dispute.state === 'open' && (
                <>
                  <Field label={label('Reason for the decision', 'سبب القرار')} value={decisionReasons[dispute.ticketId] ?? ''} editable={!busy} autoCapitalize="sentences"
                    onChangeText={text => setDecisionReasons({ ...decisionReasons, [dispute.ticketId]: text })} />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button compact icon="checkmark" disabled={busy} label={label('Waive (driver is right)', 'إعفاء (السائق محق)')} onPress={() => void run(async () => {
                      await attendants.decideDispute(dispute.ticketId, 'waive', decisionReasons[dispute.ticketId] ?? '');
                      await showDisputes(disputeState);
                      return label('Waived. It counts in your monthly waivers.', 'تم الإعفاء، ويُحتسب ضمن إعفاءاتك الشهرية.');
                    })} />
                    <Button compact kind="secondary" icon="hammer-outline" disabled={busy} label={label('Uphold (driver must pay)', 'تأييد (على السائق الدفع)')} onPress={() => void run(async () => {
                      await attendants.decideDispute(dispute.ticketId, 'uphold', decisionReasons[dispute.ticketId] ?? '');
                      await showDisputes(disputeState);
                      return label('Upheld. The ticket is unpaid again.', 'تم التأييد، والتذكرة غير مدفوعة مجددًا.');
                    })} />
                  </View>
                </>
              )}
            </Panel>
          ))}
        </Section>
      )}

      {part === 'review' && (
        <Section title={label('Waiver review (the Chair)', 'مراجعة الإعفاءات (الرئيس)')}>
          <Panel>
            <Field label={label('Month', 'الشهر')} value={reviewMonth} onChangeText={setReviewMonth} editable={!busy} keyboardType="numbers-and-punctuation"
              hint={label('YYYY-MM, blank for this month', 'YYYY-MM، فارغ للشهر الحالي')} />
            <Button kind="secondary" icon="document-text-outline" disabled={busy} label={label('Show members to review', 'اعرض الأعضاء للمراجعة')}
              onPress={() => void run(async () => setReview(await attendants.waiverReviews(reviewMonth.trim() === '' ? undefined : reviewMonth.trim())))} />
          </Panel>
          {review && review.reviews.length === 0 && (
            <Empty icon="checkmark-circle-outline" title={label(`No member waived more than ${review.threshold} tickets in ${review.month}.`, `لم يُعفِ أي عضو أكثر من ${review.threshold} تذاكر في ${review.month}.`)} />
          )}
          {review?.reviews.map(member => (
            <Panel key={member.memberId}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Text variant="heading" style={{ flex: 1 }}>{label('Member', 'العضو')} {shortRef(member.memberId)}</Text>
                <Pill tone="warning" label={`${member.waiverCount} ${label('waivers', 'إعفاءات')}`} />
              </View>
              <List>
                {member.waivers.map(waiver => (
                  <Row key={waiver.ticketId} title={waiver.reason} subtitle={`${moment(waiver.waivedAt, language, 'date')}  ·  ${shortRef(waiver.ticketId)}${waiver.throughDispute ? `  ·  ${label('dispute', 'اعتراض')}` : ''}`} />
                ))}
              </List>
            </Panel>
          ))}
        </Section>
      )}
    </Page>
  );
}
