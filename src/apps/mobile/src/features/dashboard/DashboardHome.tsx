import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  committeeError,
  createCommitteeClient,
  type AuditLine,
  type CommitteeClient,
  type MoneyDashboard,
  type MoneyFigures,
  type SiteMoneyDetail,
} from '@5osh-hatgebak/shared-client/committee/committee-client';
import { useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';

type Page = 'money' | 'site' | 'audit';

/**
 * The committee dashboard (Zeyad's slice of the team work plan, task D8's money part): the money check per district
 * and site ranked by the cash gap, one site's drill-down, and the audit-log view with the chain check. The screen
 * collects a month and a place and shows the server's answer; who may see which district is the server's decision
 * (Rule A, task C17). Nothing is saved on the device.
 */
export function DashboardHome({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createCommitteeClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <DashboardScreens client={client} language={language} /> : <Text>Server address required.</Text>;
}

function DashboardScreens({ client, language }: { client: CommitteeClient; language: ScreenProps['language'] }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [page, setPage] = useState<Page>('money');
  const [month, setMonth] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [dashboard, setDashboard] = useState<MoneyDashboard>();
  const [detail, setDetail] = useState<SiteMoneyDetail>();
  const [entries, setEntries] = useState<readonly AuditLine[]>();
  const [chain, setChain] = useState<boolean>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(committeeError(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const asked = () => ({ ...(month.trim() === '' ? {} : { month: month.trim() }), ...(districtId.trim() === '' ? {} : { districtId: districtId.trim() }) });
  const action = (name: string, work: () => Promise<void>, disabled = false) => <Button label={name} disabled={busy || disabled} onPress={() => void run(work)} />;
  const field = (name: string, value: string, change: (text: string) => void) => (
    <View>
      <Text>{name}</Text>
      <TextInput accessibilityLabel={name} style={styles.input} autoCorrect={false} value={value} onChangeText={change} editable={!busy} />
    </View>
  );
  const figures = (money: MoneyFigures) =>
    `${label('Due', 'المستحق')} ${money.due} · ${label('App', 'التطبيق')} ${money.paidInApp} · ${label('Cash', 'النقد')} ${money.cashTicked} · ${label('Deposited', 'المودع')} ${money.depositsConfirmed} · ${label('Gap', 'الفجوة')} ${money.gap} EGP`;
  const summary = dashboard?.districts.reduce(
    (sum, district) => ({
      due: sum.due + district.totals.due,
      paidInApp: sum.paidInApp + district.totals.paidInApp,
      cashTicked: sum.cashTicked + district.totals.cashTicked,
      depositsConfirmed: sum.depositsConfirmed + district.totals.depositsConfirmed,
      gap: sum.gap + district.totals.gap,
    }),
    { due: 0, paidInApp: 0, cashTicked: 0, depositsConfirmed: 0, gap: 0 },
  );
  const navigation: { page: Page; title: string }[] = [
    { page: 'money', title: label('Money check', 'مراجعة النقد') },
    { page: 'audit', title: label('Audit log', 'سجل المراجعة') },
  ];

  return (
    <>
      {navigation.filter((item) => item.page !== page).map((item) => (
        <Button key={item.page} label={item.title} disabled={busy} onPress={() => { setPage(item.page); setNotice(''); }} />
      ))}
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {page === 'money' && (
        <>
          <Text accessibilityRole="header" style={styles.heading}>{label('Money check', 'مراجعة النقد')}</Text>
          {field(label('Month (YYYY-MM, blank for this month)', 'الشهر (YYYY-MM، فارغ للشهر الحالي)'), month, setMonth)}
          {field(label('District (blank: your district, or all for the Chair)', 'المنطقة (فارغ: منطقتك، أو الكل للرئيس)'), districtId, setDistrictId)}
          {action(label('Show the money check', 'اعرض مراجعة النقد'), async () => setDashboard(await client.moneyCheck(asked())))}
          {dashboard && summary && (
            <>
              <Text>{label('Month', 'الشهر')} {dashboard.month} · {label('Summary', 'الإجمالي')}: {figures(summary)}</Text>
              {dashboard.districts.length === 0 && <Text>{label('No sites to show.', 'لا توجد مواقف لعرضها.')}</Text>}
              {dashboard.districts.map((district) => (
                <View key={district.districtId} style={{ gap: 8 }}>
                  <Text style={{ fontWeight: '600' }}>{label('District', 'المنطقة')} {district.districtId}: {figures(district.totals)}</Text>
                  {district.sites.map((site, index) => (
                    <View key={site.siteId} style={{ gap: 4 }}>
                      <Text>{index + 1}. {site.label} ({site.siteId}) · {figures(site.figures)}</Text>
                      <Button label={label('Drill down', 'التفاصيل')} disabled={busy} onPress={() => void run(async () => { setDetail(await client.siteMoneyCheck(site.siteId, dashboard.month)); setPage('site'); })} />
                    </View>
                  ))}
                </View>
              ))}
            </>
          )}
        </>
      )}
      {page === 'site' && detail && (
        <>
          <Text accessibilityRole="header" style={styles.heading}>{detail.site.label}</Text>
          <Text>{label('Month', 'الشهر')} {detail.month} · {figures(detail.figures)}</Text>
          <Text style={{ fontWeight: '600' }}>{label('Tickets closed', 'التذاكر المغلقة')} ({detail.tickets.length})</Text>
          {detail.tickets.map((ticket) => (
            <Text key={ticket.ticketId}>{new Date(ticket.closedAt).toLocaleString(language)} · {ticket.fee} EGP · {ticket.paymentStatus}</Text>
          ))}
          <Text style={{ fontWeight: '600' }}>{label('Deposits', 'الإيداعات')} ({detail.deposits.length})</Text>
          {detail.deposits.map((deposit) => (
            <Text key={deposit.depositId}>{deposit.shiftDay} · {deposit.amount} EGP · {deposit.state}</Text>
          ))}
          <Button label={label('Back to the money check', 'العودة إلى مراجعة النقد')} disabled={busy} onPress={() => setPage('money')} />
        </>
      )}
      {page === 'audit' && (
        <>
          <Text accessibilityRole="header" style={styles.heading}>{label('Audit log', 'سجل المراجعة')}</Text>
          {field(label('District (blank for everything you may see)', 'المنطقة (فارغ لكل ما يمكنك رؤيته)'), districtId, setDistrictId)}
          {action(label('Show the log', 'اعرض السجل'), async () => setEntries(await client.auditLog(districtId.trim() === '' ? undefined : districtId.trim())))}
          {action(label('Verify the chain', 'تحقق من السلسلة'), async () => setChain(await client.auditChainIntact()))}
          {chain !== undefined && <Text>{chain ? label('The chain verifies: no entry was altered or cut.', 'السلسلة سليمة: لم يُعدَّل أو يُقطع أي قيد.') : label('The chain does NOT verify.', 'السلسلة غير سليمة.')}</Text>}
          {entries?.length === 0 && <Text>{label('No entries.', 'لا توجد قيود.')}</Text>}
          {entries?.map((entry) => (
            <Text key={entry.id}>
              #{entry.id} · {new Date(entry.recordedAt).toLocaleString(language)} · {entry.operation} · {entry.actorKind}{entry.personId === undefined ? '' : ` ${entry.personId}`}{entry.reason === undefined ? '' : ` · ${entry.reason}`}
            </Text>
          ))}
        </>
      )}
    </>
  );
}
