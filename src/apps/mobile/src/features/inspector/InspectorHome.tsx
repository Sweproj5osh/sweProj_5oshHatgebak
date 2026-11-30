import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createStaffClient, staffError, type StaffClient, type StaffDeposit } from '@5osh-hatgebak/shared-client/staff/staff-client';
import { useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';

/**
 * Inspector mode, the deposit part (task D7, the team work plan): the deposits recorded at a site in the inspector's
 * zone, each confirmed in one tap or rejected with a reason. The server decides whether this inspector may act on the
 * site (Rule A); the screen only shows its answer. The priority list and the plate look-up are Zeyad's slice.
 */
export function InspectorHome({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createStaffClient(fetchHandle(address), token, randomUUID) : undefined), [address, token]);
  return client ? <InspectorDeposits client={client} language={language} /> : <Text>Server address required.</Text>;
}

function InspectorDeposits({ client, language }: { client: StaffClient; language: ScreenProps['language'] }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [siteId, setSiteId] = useState('');
  const [deposits, setDeposits] = useState<readonly StaffDeposit[]>();
  const [reasons, setReasons] = useState<Record<string, string>>({});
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
      setNotice(staffError(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const load = async () => setDeposits(await client.siteDeposits(siteId.trim()));
  const action = (name: string, work: () => Promise<void>, disabled = false) => <Button label={name} disabled={busy || disabled} onPress={() => void run(work)} />;
  const stateText = (state: string) =>
    ({ recorded: label('Recorded, awaiting you', 'مسجل، في انتظارك'), confirmed: label('Confirmed', 'مؤكد'), rejected: label('Rejected', 'مرفوض') })[state] ?? state;

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>
        {label('Cash deposits', 'إيداعات النقد')}
      </Text>
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      <View>
        <Text>{label('Site reference', 'معرف الموقف')}</Text>
        <TextInput accessibilityLabel={label('Site reference', 'معرف الموقف')} style={styles.input} autoCorrect={false} value={siteId} onChangeText={setSiteId} editable={!busy} />
      </View>
      {action(label('Show deposits', 'اعرض الإيداعات'), load, !siteId.trim())}
      {deposits?.length === 0 && <Text>{label('No deposits at this site.', 'لا توجد إيداعات في هذا الموقف.')}</Text>}
      {deposits?.map((deposit) => (
        <View key={deposit.depositId} style={{ gap: 8 }}>
          <Text>
            {deposit.receiptNumber} · {deposit.amount} EGP · {deposit.shiftDay} · {deposit.attendantId}
          </Text>
          <Text>{stateText(deposit.state)}{deposit.reason === undefined ? '' : ` · ${deposit.reason}`}</Text>
          {deposit.state === 'recorded' && (
            <>
              {action(label('Confirm against the record', 'أكد مطابقة السجل'), async () => {
                await client.confirmDeposit(deposit.depositId);
                await load();
              })}
              <TextInput
                accessibilityLabel={label('Reason for rejecting', 'سبب الرفض')}
                placeholder={label('Reason for rejecting', 'سبب الرفض')}
                style={styles.input}
                value={reasons[deposit.depositId] ?? ''}
                onChangeText={(text) => setReasons((previous) => ({ ...previous, [deposit.depositId]: text }))}
                editable={!busy}
              />
              {action(label('Reject', 'ارفض'), async () => {
                await client.rejectDeposit(deposit.depositId, (reasons[deposit.depositId] ?? '').trim());
                await load();
              }, !(reasons[deposit.depositId] ?? '').trim())}
            </>
          )}
        </View>
      ))}
    </>
  );
}
