import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { committeeError } from '@5osh-hatgebak/shared-client/committee/committee-client';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  APPROVAL_STATES,
  createApprovalsClient,
  type ApprovalLine,
  type ApprovalsClient,
  type ApprovalState,
  type PriceHistoryView,
} from '@5osh-hatgebak/shared-client/committee/approvals-client';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Button, Choices, Empty, Field, labeller, List, Loading, money, moment, Notice, Page, Panel, Pill, Row, Section, shortRef, space, Stat, Text, useRun, type PillTone } from '../../ui';
import { SitePicker, useCommitteeZones, wholeNumber } from './screen-kit';

/**
 * The committee's prices and approvals screen (Karim's slice of the team work plan, screen 10): a site's price history,
 * a request for a new price with a reason, and the requests by state. The Chair sees every request and approves or
 * rejects with a reason; a member sees their own. The server decides who may, applies an approved price at once and
 * refuses what is not allowed (Rule A); the screen shows its answer.
 */
export function PricesAndApprovals({ token, language, focused }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createApprovalsClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <PricesScreen client={client} token={token} language={language} focused={focused} /> : <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
}

type Part = 'requests' | 'prices' | 'unpaid';

function PricesScreen({ client, token, language, focused }: { client: ApprovalsClient; token: string; language: ScreenProps['language']; focused: boolean }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(committeeError);
  const [part, setPart] = useState<Part>('requests');
  const [historySite, setHistorySite] = useState('');
  const [history, setHistory] = useState<PriceHistoryView>();
  const [site, setSite] = useState('');
  const [firstHour, setFirstHour] = useState('');
  const [laterHour, setLaterHour] = useState('');
  const [dailyCap, setDailyCap] = useState('');
  const [reason, setReason] = useState('');
  const [state, setState] = useState<ApprovalState>('pending');
  const [requests, setRequests] = useState<readonly ApprovalLine[]>();
  const [rejectionReasons, setRejectionReasons] = useState<Readonly<Record<string, string>>>({});
  const [blockHours, setBlockHours] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const zones = useCommitteeZones(token);

  const stateName = (each: ApprovalState) =>
    ({ pending: label('Waiting', 'في الانتظار'), approved: label('Approved', 'موافق عليه'), rejected: label('Rejected', 'مرفوض') })[each];
  const stateTone = (each: ApprovalState): PillTone => ({ pending: 'warning' as const, approved: 'success' as const, rejected: 'danger' as const })[each];
  const showRequests = async (shown: ApprovalState) => {
    setState(shown);
    setRequests(await client.requests(shown));
  };
  const describe = (request: ApprovalLine) => {
    if (request.kind === 'price change') return `${label('Price change', 'تغيير السعر')} · ${siteLabel(request.change.siteId ?? '')}`;
    if (request.kind === 'unpaid block hours') return `${label('Unpaid tickets block after', 'حظر التذاكر غير المدفوعة بعد')} ${request.change.hours} ${label('hours', 'ساعة')}`;
    const move = { 'licence suspension': label('Suspend licence', 'إيقاف الرخصة'), 'licence revocation': label('Revoke licence', 'إلغاء الرخصة'), 'licence reinstatement': label('Reinstate licence', 'إعادة الرخصة') }[request.kind];
    return `${move} · ${shortRef(request.change.licenceId ?? '')}`;
  };
  const refused = (text: string) => setNotice({ tone: 'error', text });
  const siteLabel = (siteId: string) => zones?.flatMap(zone => zone.sites).find(each => each.siteId === siteId)?.label ?? shortRef(siteId);

  useEffect(() => {
    if (focused && part === 'requests') void run(() => showRequests(state));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inbox is read again each time it comes into view
  }, [focused, part]);

  return (
    <Page onRefresh={part === 'requests' ? () => void run(() => showRequests(state)) : undefined}>
      <Choices value={part} onChange={next => { setPart(next); setNotice(undefined); }} options={[
        { value: 'requests', label: label('Requests', 'الطلبات'), icon: 'file-tray-outline' },
        { value: 'prices', label: label('Prices', 'الأسعار'), icon: 'pricetag-outline' },
        { value: 'unpaid', label: label('Unpaid tickets', 'التذاكر غير المدفوعة'), icon: 'timer-outline' },
      ]} />
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />

      {part === 'requests' && (
        <Section hint={label('The Chair sees every request; a member sees their own.', 'يرى الرئيس كل الطلبات؛ ويرى العضو طلباته.')}>
          <Choices disabled={busy} value={state} onChange={each => void run(() => showRequests(each))} options={APPROVAL_STATES.map(each => ({ value: each, label: stateName(each) }))} />
          {requests === undefined && busy && <Loading rows={2} />}
          {requests?.length === 0 && <Empty icon="file-tray-outline" title={label('No requests.', 'لا توجد طلبات.')} />}
          {requests?.map(request => (
            <Panel key={request.approvalRequestId}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                <Text variant="heading" style={{ flex: 1 }}>{describe(request)}</Text>
                <Pill label={stateName(request.state)} tone={stateTone(request.state)} />
              </View>
              {request.kind === 'price change' && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
                  <Stat label={label('First hour', 'الساعة الأولى')} value={money(request.change.firstHourFee, language)} />
                  <Stat label={label('Each later hour', 'كل ساعة تالية')} value={money(request.change.eachLaterHourFee, language)} />
                  <Stat label={label('Daily cap', 'الحد اليومي')} value={money(request.change.dailyCap, language)} />
                </View>
              )}
              <Text tone="muted">{label('Why', 'السبب')}: {request.reason}</Text>
              <Text variant="caption" tone="faint">{label('Asked by', 'مقدم الطلب')} {shortRef(request.requesterId)} · {moment(request.filedAt, language)}</Text>
              {request.decidedBy && (
                <Text variant="caption" tone="muted">{stateName(request.state)} {label('by', 'بواسطة')} {shortRef(request.decidedBy)}{request.decisionReason ? `: ${request.decisionReason}` : ''}</Text>
              )}
              {request.state === 'pending' && (
                <>
                  <Button icon="checkmark" disabled={busy} label={label('Approve', 'موافقة')} onPress={() => void run(async () => {
                    await client.approve(request.approvalRequestId);
                    await showRequests(state);
                    return label('Approved and applied.', 'تمت الموافقة والتطبيق.');
                  })} />
                  <Field label={label('Reason for rejecting', 'سبب الرفض')} value={rejectionReasons[request.approvalRequestId] ?? ''} editable={!busy} autoCapitalize="sentences"
                    onChangeText={text => setRejectionReasons({ ...rejectionReasons, [request.approvalRequestId]: text })} />
                  <Button kind="secondary" icon="close" disabled={busy} label={label('Reject', 'رفض')} onPress={() => void run(async () => {
                    await client.reject(request.approvalRequestId, rejectionReasons[request.approvalRequestId] ?? '');
                    await showRequests(state);
                    return label('Rejected.', 'تم الرفض.');
                  })} />
                </>
              )}
            </Panel>
          ))}
        </Section>
      )}

      {part === 'prices' && (
        <>
          <Section title={label('Price history', 'سجل الأسعار')}>
            <Panel>
              <SitePicker zones={zones} value={historySite} onChange={setHistorySite} editable={!busy} />
              <Button kind="secondary" icon="reader-outline" disabled={busy} label={label('Show the prices', 'اعرض الأسعار')} onPress={() => void run(async () => setHistory(await client.priceHistory(historySite.trim())))} />
            </Panel>
            {history && (
              <>
                {history.current ? (
                  <Panel tone="accent">
                    <Text variant="label">{label('In force now', 'السعر الساري')}</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
                      <Stat label={label('First hour', 'الساعة الأولى')} value={money(history.current.firstHourFee, language)} />
                      <Stat label={label('Each later hour', 'كل ساعة تالية')} value={money(history.current.eachLaterHourFee, language)} />
                      <Stat label={label('Daily cap', 'الحد اليومي')} value={money(history.current.dailyCap, language)} />
                    </View>
                  </Panel>
                ) : <Notice notice={{ tone: 'info', text: label('No price in force yet.', 'لا يوجد سعر سارٍ بعد.') }} />}
                {history.versions.length > 0 && (
                  <List>
                    {history.versions.map(version => (
                      <Row key={version.versionId} title={moment(version.validFrom, language)}
                        subtitle={`${money(version.firstHourFee, language)}  ·  ${money(version.eachLaterHourFee, language)}  ·  ${label('cap', 'الحد')} ${money(version.dailyCap, language)}`} />
                    ))}
                  </List>
                )}
              </>
            )}
          </Section>
          <Section title={label('Request a new price', 'طلب سعر جديد')} hint={label('A member\'s request waits for the Chair; the Chair\'s own is in force at once.', 'طلب العضو ينتظر الرئيس؛ وطلب الرئيس يسري فورًا.')}>
            <Panel>
              <SitePicker zones={zones} value={site} onChange={setSite} editable={!busy} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                <View style={{ flexGrow: 1, flexBasis: 140 }}><Field label={label('First hour (EGP)', 'الساعة الأولى (جنيه)')} keyboardType="number-pad" value={firstHour} onChangeText={setFirstHour} editable={!busy} /></View>
                <View style={{ flexGrow: 1, flexBasis: 140 }}><Field label={label('Each later hour (EGP)', 'كل ساعة تالية (جنيه)')} keyboardType="number-pad" value={laterHour} onChangeText={setLaterHour} editable={!busy} /></View>
                <View style={{ flexGrow: 1, flexBasis: 140 }}><Field label={label('Daily cap (EGP)', 'الحد اليومي (جنيه)')} keyboardType="number-pad" value={dailyCap} onChangeText={setDailyCap} editable={!busy} /></View>
              </View>
              <Field label={label('Reason', 'السبب')} value={reason} onChangeText={setReason} editable={!busy} autoCapitalize="sentences" />
              <Button icon="send-outline" busy={busy} label={label('Send the request', 'أرسل الطلب')} onPress={() => void run(async () => {
                const asked = { firstHourFee: wholeNumber(firstHour), eachLaterHourFee: wholeNumber(laterHour), dailyCap: wholeNumber(dailyCap) };
                if (asked.firstHourFee === undefined || asked.eachLaterHourFee === undefined || asked.dailyCap === undefined) {
                  return refused(label('Type the three prices as whole pounds.', 'اكتب الأسعار الثلاثة بالجنيه الكامل.'));
                }
                const sent = await client.requestPriceChange(site.trim(), { firstHourFee: asked.firstHourFee, eachLaterHourFee: asked.eachLaterHourFee, dailyCap: asked.dailyCap }, reason);
                setReason('');
                return sent.state === 'approved'
                  ? label('Approved and in force now (the Chair acted directly).', 'تمت الموافقة والسعر سارٍ الآن (قرار مباشر من الرئيس).')
                  : label('Sent. It waits for the Chair.', 'أُرسل الطلب وينتظر الرئيس.');
              })} />
            </Panel>
          </Section>
        </>
      )}

      {part === 'unpaid' && (
        <Section title={label('Unpaid tickets block time (the Chair)', 'مدة حظر التذاكر غير المدفوعة (الرئيس)')}
          hint={label('A ticket unpaid this many hours after it closes blocks the driver and the car. The base case is 48.', 'التذكرة غير المدفوعة بعد هذه الساعات من إغلاقها تحظر السائق والسيارة. القيمة الأساسية 48.')}>
          <Panel>
            <Field label={label('Hours', 'الساعات')} keyboardType="number-pad" value={blockHours} onChangeText={setBlockHours} editable={!busy} />
            <Field label={label('Reason', 'السبب')} value={blockReason} onChangeText={setBlockReason} editable={!busy} autoCapitalize="sentences" />
            <Button icon="timer-outline" busy={busy} label={label('Set the hours', 'اضبط الساعات')} onPress={() => void run(async () => {
              const hours = wholeNumber(blockHours);
              if (hours === undefined) return refused(label('Type the hours as a whole number.', 'اكتب الساعات كرقم صحيح.'));
              await client.requestBlockHours(hours, blockReason);
              setBlockReason('');
              return label(`From now, unpaid tickets block after ${hours} hours.`, `من الآن، تُحظر التذاكر غير المدفوعة بعد ${hours} ساعة.`);
            })} />
          </Panel>
        </Section>
      )}
    </Page>
  );
}
