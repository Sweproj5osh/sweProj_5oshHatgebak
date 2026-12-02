import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { staffError, type StaffDeposit } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, Empty, Field, labeller, List, money, moment, Notice, Page, Panel, Pill, Row, Section, Sheet, space, Text, useLanguage, useRun, useTheme } from '../../ui';
import { depositWord, staffClient } from '../staff/staff-session';
import { useShift } from './shift';

/** The cash handed over at the end of a shift (task D5), with the receipt the server issues (ADR-12). */
export function AttendantDeposits({ token, language, focused }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const { siteId, refreshShift } = useShift(client);
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState<StaffDeposit>();
  const [deposits, setDeposits] = useState<readonly StaffDeposit[]>([]);
  const whole = (text: string) => /^\d+$/.test(text.trim());

  useEffect(() => {
    if (focused && client) void run(async () => {
      await refreshShift();
      setDeposits(await client.ownDeposits());
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  return (
    <Page onRefresh={() => void run(async () => { await refreshShift(); setDeposits(await client.ownDeposits()); })}>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      <Section title={label('Record a deposit', 'سجل إيداعًا')} hint={siteId === undefined ? label('Clock in on the Shift tab to record a deposit.', 'سجل الحضور من تبويب الوردية لتسجيل إيداع.') : undefined}>
        <Panel>
          <Field label={label('Amount handed over, in whole pounds', 'المبلغ المسلم بالجنيه')} keyboardType="number-pad" value={amount} onChangeText={setAmount} editable={!busy}
            error={amount.trim() !== '' && !whole(amount) ? label('Whole pounds only, digits 0 to 9.', 'جنيهات كاملة فقط، بالأرقام.') : undefined} />
          <Button icon="wallet-outline" busy={busy} disabled={siteId === undefined || !whole(amount)} label={label('Record deposit', 'سجل الإيداع')} onPress={() => void run(async () => {
            const recorded = await client.recordDeposit(Number(amount.trim()));
            setAmount('');
            setReceipt(recorded);
            setDeposits(await client.ownDeposits());
          })} />
        </Panel>
      </Section>

      <Section title={label('My deposits', 'إيداعاتي')}>
        {deposits.length === 0 ? (
          <Text tone="muted">{label('No deposits yet.', 'لا توجد إيداعات بعد.')}</Text>
        ) : (
          <List>
            {deposits.map(deposit => {
              const state = depositWord(deposit.state, language);
              return (
                <Row key={deposit.depositId} disabled={busy} leading={<Badge icon="receipt-outline" />} title={deposit.receiptNumber} subtitle={deposit.shiftDay}
                  trailing={<View style={{ alignItems: 'flex-end', gap: 4 }}><Text variant="label">{money(deposit.amount, language)}</Text><Pill label={state.text} tone={state.tone} /></View>}
                  onPress={() => setReceipt(deposit)} />
              );
            })}
          </List>
        )}
      </Section>
      <Sheet visible={receipt !== undefined} title={label('Receipt', 'الإيصال')} onClose={() => setReceipt(undefined)}>
        {receipt && <Receipt deposit={receipt} />}
      </Sheet>
    </Page>
  );
}

/** The deposit receipt as the server wrote it, on a paper-white slip with its number large enough to read out. */
function Receipt({ deposit }: { deposit: StaffDeposit }) {
  const theme = useTheme();
  const language = useLanguage();
  const state = depositWord(deposit.state, language);
  return (
    <View style={{ gap: space.md }}>
      <Panel style={{ backgroundColor: theme.plateFace, borderStyle: 'dashed', borderColor: theme.lineStrong }}>
        <Text variant="title" style={{ color: theme.plateInk }}>{deposit.receiptNumber}</Text>
        <Text style={{ color: theme.plateInk }}>{deposit.receiptText}</Text>
      </Panel>
      {deposit.reason !== undefined && <Text tone="danger">{deposit.reason}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Text variant="caption" tone="faint">{moment(deposit.recordedAt, language)}</Text>
        <Pill label={state.text} tone={state.tone} />
      </View>
    </View>
  );
}
