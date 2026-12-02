import { useState } from 'react';
import { View } from 'react-native';
import { staffError, type StaffDeposit } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Button, Empty, Field, labeller, money, Notice, Page, Panel, Pill, Section, shortRef, space, Text, useRun } from '../../ui';
import { depositWord, staffClient } from '../staff/staff-session';

/**
 * Inspector mode, the deposit part (task D7, the team work plan): the deposits recorded at a site in the inspector's
 * zone, each confirmed in one tap or rejected with a reason. The server decides whether this inspector may act on the
 * site (Rule A); the screen only shows its answer. The priority list and the plate look-up are Zeyad's slice.
 */
export function InspectorHome({ token, language }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const [siteId, setSiteId] = useState('');
  const [deposits, setDeposits] = useState<readonly StaffDeposit[]>();
  const [reasons, setReasons] = useState<Record<string, string>>({});

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  const load = async () => setDeposits(await client.siteDeposits(siteId.trim()));
  return (
    <Page onRefresh={siteId.trim() ? () => void run(load) : undefined}>
      <Panel>
        <Field label={label('Site reference', 'معرف الموقف')} value={siteId} onChangeText={setSiteId} editable={!busy} />
        <Button icon="search-outline" busy={busy && deposits === undefined} disabled={busy || !siteId.trim()} label={label('Show deposits', 'اعرض الإيداعات')} onPress={() => void run(load)} />
      </Panel>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      {deposits?.length === 0 && <Empty icon="wallet-outline" title={label('No deposits at this site.', 'لا توجد إيداعات في هذا الموقف.')} />}
      {deposits && deposits.length > 0 && (
        <Section title={label('Deposits', 'الإيداعات')}>
          {deposits.map(deposit => {
            const state = depositWord(deposit.state, language);
            const reason = reasons[deposit.depositId] ?? '';
            return (
              <Panel key={deposit.depositId}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.md }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="heading">{money(deposit.amount, language)}</Text>
                    <Text variant="caption" tone="muted">{deposit.receiptNumber}  ·  {deposit.shiftDay}</Text>
                    <Text variant="caption" tone="muted">{label('Attendant', 'السايس')} {shortRef(deposit.attendantId)}</Text>
                  </View>
                  <Pill label={state.text} tone={state.tone} />
                </View>
                {deposit.reason !== undefined && <Text tone="danger">{deposit.reason}</Text>}
                {deposit.state === 'recorded' && (
                  <>
                    <Button icon="checkmark" disabled={busy} label={label('Confirm against the record', 'أكد مطابقة السجل')} onPress={() => void run(async () => {
                      await client.confirmDeposit(deposit.depositId);
                      await load();
                    })} />
                    <Field label={label('Reason for rejecting', 'سبب الرفض')} value={reason} editable={!busy}
                      onChangeText={text => setReasons(previous => ({ ...previous, [deposit.depositId]: text }))} />
                    <Button kind="secondary" icon="close" disabled={busy || !reason.trim()} label={label('Reject', 'ارفض')} onPress={() => void run(async () => {
                      await client.rejectDeposit(deposit.depositId, reason.trim());
                      await load();
                    })} />
                  </>
                )}
              </Panel>
            );
          })}
        </Section>
      )}
    </Page>
  );
}
