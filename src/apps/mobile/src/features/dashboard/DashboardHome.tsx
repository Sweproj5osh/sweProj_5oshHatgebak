import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  committeeError,
  createCommitteeClient,
  type CommitteeClient,
  type MoneyDashboard,
  type MoneyFigures,
  type SiteMoneyDetail,
} from '@5osh-hatgebak/shared-client/committee/committee-client';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Button, Empty, Field, labeller, List, Loading, money, moment, Notice, Page, Panel, Row, Section, Sheet, shortRef, space, Stat, Text, useRun, type Language } from '../../ui';

/** The committee's read-only client, made once per session for the screen that uses it. */
export function useCommitteeClient(token: string) {
  const address = serverAddress();
  return useMemo(() => (address ? createCommitteeClient(fetchHandle(address), token) : undefined), [address, token]);
}

/**
 * The committee dashboard (Zeyad's slice of the team work plan, task D8's money part): the money check per district
 * and site ranked by the cash gap, and one site's drill-down. The screen collects a month and a place and shows the
 * server's answer; who may see which district is the server's decision (Rule A, task C17). Nothing is saved on the
 * device.
 */
export function DashboardHome({ token, language, focused }: ScreenProps) {
  const client = useCommitteeClient(token);
  return client ? <MoneyCheck client={client} language={language} focused={focused} /> : <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
}

function Figures({ money: figures, language }: { money: MoneyFigures; language: Language }) {
  const label = labeller(language);
  return (
    <View style={{ gap: space.lg }}>
      <Stat large label={label('Cash gap', 'فجوة النقد')} value={money(figures.gap, language)} tone={figures.gap > 0 ? 'danger' : 'success'} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
        <Stat label={label('Due', 'المستحق')} value={money(figures.due, language)} />
        <Stat label={label('Paid in the app', 'مدفوع بالتطبيق')} value={money(figures.paidInApp, language)} />
        <Stat label={label('Cash ticked', 'نقد مسجل')} value={money(figures.cashTicked, language)} />
        <Stat label={label('Deposited', 'المودع')} value={money(figures.depositsConfirmed, language)} />
      </View>
    </View>
  );
}

function MoneyCheck({ client, language, focused }: { client: CommitteeClient; language: Language; focused: boolean }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(committeeError);
  const [month, setMonth] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [dashboard, setDashboard] = useState<MoneyDashboard>();
  const [detail, setDetail] = useState<SiteMoneyDetail>();

  const asked = () => ({ ...(month.trim() === '' ? {} : { month: month.trim() }), ...(districtId.trim() === '' ? {} : { districtId: districtId.trim() }) });
  const load = () => run(async () => setDashboard(await client.moneyCheck(asked())));
  useEffect(() => {
    if (focused && dashboard === undefined) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when the screen first comes into view
  }, [focused]);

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

  return (
    <Page onRefresh={() => void load()}>
      <Panel>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <View style={{ flexGrow: 1, flexBasis: 160 }}>
            <Field label={label('Month', 'الشهر')} value={month} onChangeText={setMonth} editable={!busy} keyboardType="numbers-and-punctuation" hint={label('YYYY-MM, blank for this month', 'YYYY-MM، فارغ للشهر الحالي')} />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 160 }}>
            <Field label={label('District', 'المنطقة')} value={districtId} onChangeText={setDistrictId} editable={!busy} hint={label('Blank: your district, or all for the Chair', 'فارغ: منطقتك، أو الكل للرئيس')} />
          </View>
        </View>
        <Button kind="secondary" icon="bar-chart-outline" busy={busy} label={label('Show the money check', 'اعرض مراجعة النقد')} onPress={() => void load()} />
      </Panel>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      {dashboard === undefined && busy && <Loading />}
      {dashboard && summary && (
        <>
          <Section title={`${label('Summary for', 'الإجمالي عن')} ${dashboard.month}`}>
            <Panel><Figures money={summary} language={language} /></Panel>
          </Section>
          {dashboard.districts.length === 0 && <Empty icon="map-outline" title={label('No sites to show.', 'لا توجد مواقف لعرضها.')} />}
          {dashboard.districts.map(district => (
            <Section key={district.districtId} title={`${label('District', 'المنطقة')} ${shortRef(district.districtId)}`}
              hint={`${label('Gap', 'الفجوة')} ${money(district.totals.gap, language)}  ·  ${label('Due', 'المستحق')} ${money(district.totals.due, language)}`}>
              <List>
                {district.sites.map((site, index) => (
                  <Row key={site.siteId} leading={<Text variant="label" tone="faint" style={{ width: 22 }}>{index + 1}</Text>} title={site.label}
                    subtitle={`${label('Due', 'المستحق')} ${money(site.figures.due, language)}`}
                    trailing={<View style={{ alignItems: 'flex-end' }}><Text variant="caption" tone="muted">{label('Gap', 'الفجوة')}</Text><Text variant="bodyStrong" tone={site.figures.gap > 0 ? 'danger' : 'success'}>{money(site.figures.gap, language)}</Text></View>}
                    onPress={() => void run(async () => setDetail(await client.siteMoneyCheck(site.siteId, dashboard.month)))} />
                ))}
              </List>
            </Section>
          ))}
        </>
      )}
      <Sheet visible={detail !== undefined} title={detail?.site.label ?? ''} onClose={() => setDetail(undefined)}>
        {detail && (
          <>
            <Text tone="muted">{label('Month', 'الشهر')} {detail.month}</Text>
            <Panel><Figures money={detail.figures} language={language} /></Panel>
            <Section title={`${label('Tickets closed', 'التذاكر المغلقة')} (${detail.tickets.length})`}>
              {detail.tickets.length > 0 && (
                <List>
                  {detail.tickets.map(ticket => <Row key={ticket.ticketId} title={money(ticket.fee, language)} subtitle={moment(ticket.closedAt, language)} trailing={<Text variant="caption" tone="muted">{ticket.paymentStatus}</Text>} />)}
                </List>
              )}
            </Section>
            <Section title={`${label('Deposits', 'الإيداعات')} (${detail.deposits.length})`}>
              {detail.deposits.length > 0 && (
                <List>
                  {detail.deposits.map(deposit => <Row key={deposit.depositId} title={money(deposit.amount, language)} subtitle={deposit.shiftDay} trailing={<Text variant="caption" tone="muted">{deposit.state}</Text>} />)}
                </List>
              )}
            </Section>
          </>
        )}
      </Sheet>
    </Page>
  );
}
