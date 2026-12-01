import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  APPROVAL_STATES,
  createApprovalsClient,
  type ApprovalLine,
  type ApprovalsClient,
  type ApprovalState,
  type PriceHistoryView,
} from '@5osh-hatgebak/shared-client/committee/approvals-client';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Field, labeller, Notice, Section, useActions, wholeNumber } from './screen-kit';

/**
 * The committee's prices and approvals screen (Karim's slice of the team work plan, screen 10): a site's price history,
 * a request for a new price with a reason, and the requests by state. The Chair sees every request and approves or
 * rejects with a reason; a member sees their own. The server decides who may, applies an approved price at once and
 * refuses what is not allowed (Rule A); the screen shows its answer.
 */
export function PricesAndApprovals({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createApprovalsClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <PricesScreen client={client} language={language} /> : <Text>Server address required.</Text>;
}

function PricesScreen({ client, language }: { client: ApprovalsClient; language: ScreenProps['language'] }) {
  const label = labeller(language);
  const { busy, notice, run } = useActions();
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

  const field = (name: string, value: string, change: (text: string) => void) => <Field name={name} value={value} onChange={change} editable={!busy} />;
  const action = (name: string, work: () => Promise<string | void>) => <Button label={name} disabled={busy} onPress={() => void run(work)} />;
  const stateName = (each: ApprovalState) =>
    ({ pending: label('Waiting', 'في الانتظار'), approved: label('Approved', 'موافق عليه'), rejected: label('Rejected', 'مرفوض') })[each];
  const prices = (line: { firstHourFee?: number; eachLaterHourFee?: number; dailyCap?: number }) =>
    `${label('First hour', 'الساعة الأولى')} ${line.firstHourFee} · ${label('each later hour', 'كل ساعة تالية')} ${line.eachLaterHourFee} · ${label('daily cap', 'الحد اليومي')} ${line.dailyCap} EGP`;
  const showRequests = async (shown: ApprovalState) => {
    setState(shown);
    setRequests(await client.requests(shown));
  };
  const describe = (request: ApprovalLine) => {
    if (request.kind === 'price change') return `${label('Price change', 'تغيير السعر')} · ${request.change.siteId} · ${prices(request.change)}`;
    if (request.kind === 'unpaid block hours') return `${label('Unpaid tickets block after', 'حظر التذاكر غير المدفوعة بعد')} ${request.change.hours} ${label('hours', 'ساعة')}`;
    return `${request.kind} · ${label('licence', 'الرخصة')} ${request.change.licenceId}`;
  };

  return (
    <>
      <Notice text={notice} />

      <Section title={label('Price history', 'سجل الأسعار')} />
      {field(label('Site id', 'رقم الموقف'), historySite, setHistorySite)}
      {action(label('Show the prices', 'اعرض الأسعار'), async () => setHistory(await client.priceHistory(historySite.trim())))}
      {history && (
        <View style={{ gap: 4 }}>
          <Text style={{ fontWeight: '600' }}>
            {history.current ? `${label('Now', 'الآن')}: ${prices(history.current)}` : label('No price in force yet.', 'لا يوجد سعر سارٍ بعد.')}
          </Text>
          {history.versions.map((version) => (
            <Text key={version.versionId}>{new Date(version.validFrom).toLocaleString(language)} · {prices(version)}</Text>
          ))}
        </View>
      )}

      <Section title={label('Request a new price', 'طلب سعر جديد')} />
      {field(label('Site id', 'رقم الموقف'), site, setSite)}
      {field(label('First hour (EGP)', 'الساعة الأولى (جنيه)'), firstHour, setFirstHour)}
      {field(label('Each later hour (EGP)', 'كل ساعة تالية (جنيه)'), laterHour, setLaterHour)}
      {field(label('Daily cap (EGP)', 'الحد اليومي (جنيه)'), dailyCap, setDailyCap)}
      {field(label('Reason', 'السبب'), reason, setReason)}
      {action(label('Send the request', 'أرسل الطلب'), async () => {
        const asked = { firstHourFee: wholeNumber(firstHour), eachLaterHourFee: wholeNumber(laterHour), dailyCap: wholeNumber(dailyCap) };
        if (asked.firstHourFee === undefined || asked.eachLaterHourFee === undefined || asked.dailyCap === undefined) {
          return label('Type the three prices as whole pounds.', 'اكتب الأسعار الثلاثة بالجنيه الكامل.');
        }
        const sent = await client.requestPriceChange(site.trim(), { firstHourFee: asked.firstHourFee, eachLaterHourFee: asked.eachLaterHourFee, dailyCap: asked.dailyCap }, reason);
        setReason('');
        return sent.state === 'approved'
          ? label('Approved and in force now (the Chair acted directly).', 'تمت الموافقة والسعر سارٍ الآن (قرار مباشر من الرئيس).')
          : label('Sent. It waits for the Chair.', 'أُرسل الطلب وينتظر الرئيس.');
      })}

      <Section title={label('Unpaid tickets block time (the Chair)', 'مدة حظر التذاكر غير المدفوعة (الرئيس)')} />
      <Text>{label('A ticket unpaid this many hours after it closes blocks the driver and the car. The base case is 48.', 'التذكرة غير المدفوعة بعد هذه الساعات من إغلاقها تحظر السائق والسيارة. القيمة الأساسية 48.')}</Text>
      {field(label('Hours', 'الساعات'), blockHours, setBlockHours)}
      {field(label('Reason', 'السبب'), blockReason, setBlockReason)}
      {action(label('Set the hours', 'اضبط الساعات'), async () => {
        const hours = wholeNumber(blockHours);
        if (hours === undefined) {
          return label('Type the hours as a whole number.', 'اكتب الساعات كرقم صحيح.');
        }
        await client.requestBlockHours(hours, blockReason);
        setBlockReason('');
        return label(`From now, unpaid tickets block after ${hours} hours.`, `من الآن، تُحظر التذاكر غير المدفوعة بعد ${hours} ساعة.`);
      })}

      <Section title={label('Requests', 'الطلبات')} />
      <Text>{label('The Chair sees every request; a member sees their own.', 'يرى الرئيس كل الطلبات؛ ويرى العضو طلباته.')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {APPROVAL_STATES.map((each) => (
          <Button key={each} label={`${state === each && requests ? '✓ ' : ''}${stateName(each)}`} disabled={busy} onPress={() => void run(() => showRequests(each))} />
        ))}
      </View>
      {requests?.length === 0 && <Text>{label('No requests.', 'لا توجد طلبات.')}</Text>}
      {requests?.map((request) => (
        <View key={request.approvalRequestId} style={{ gap: 6, borderTopWidth: 1, borderColor: '#d5ddd9', paddingTop: 8 }}>
          <Text style={{ fontWeight: '600' }}>{describe(request)}</Text>
          <Text>{label('Asked by', 'مقدم الطلب')} {request.requesterId} · {new Date(request.filedAt).toLocaleString(language)} · {label('Why', 'السبب')}: {request.reason}</Text>
          {request.decidedBy && (
            <Text>{stateName(request.state)} {label('by', 'بواسطة')} {request.decidedBy}{request.decisionReason ? ` · ${request.decisionReason}` : ''}</Text>
          )}
          {request.state === 'pending' && (
            <>
              {action(label('Approve', 'موافقة'), async () => {
                await client.approve(request.approvalRequestId);
                await showRequests(state);
                return label('Approved and applied.', 'تمت الموافقة والتطبيق.');
              })}
              <Field
                name={label('Reason for rejecting', 'سبب الرفض')}
                value={rejectionReasons[request.approvalRequestId] ?? ''}
                onChange={(text) => setRejectionReasons({ ...rejectionReasons, [request.approvalRequestId]: text })}
                editable={!busy}
              />
              {action(label('Reject', 'رفض'), async () => {
                await client.reject(request.approvalRequestId, rejectionReasons[request.approvalRequestId] ?? '');
                await showRequests(state);
                return label('Rejected.', 'تم الرفض.');
              })}
            </>
          )}
        </View>
      ))}
    </>
  );
}
