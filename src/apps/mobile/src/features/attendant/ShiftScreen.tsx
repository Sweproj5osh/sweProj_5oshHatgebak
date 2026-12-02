import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { staffError } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, CameraSheet, Empty, Field, labeller, List, money, Notice, Page, Panel, Pill, Row, Section, shortRef, space, Stat, Text, useRun } from '../../ui';
import { staffClient } from '../staff/staff-session';
import { useShift } from './shift';

/**
 * The attendant's shift (task D5): clock in and out by scanning the site code, and the cash due today with the
 * payments behind it. The server binds the session to the site and answers every figure (Rule A); a write keeps its
 * request id until the server answers (Rule H) and nothing is saved on the phone (ADR-09).
 */
export function ShiftScreen({ token, language, focused }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const { siteId, setSiteId, due, setDue, refreshShift } = useShift(client);
  const [siteCode, setSiteCode] = useState('');
  const [camera, setCamera] = useState(false);

  useEffect(() => {
    if (focused) void run(async () => { await refreshShift(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  const onShift = siteId !== undefined;
  return (
    <Page onRefresh={() => void run(async () => { await refreshShift(); })}>
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      <Panel tone={onShift ? 'accent' : 'plain'}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Badge icon={onShift ? 'location-outline' : 'time-outline'} tone={onShift ? 'accent' : 'neutral'} size={48} />
          <View style={{ flex: 1 }}>
            <Text variant="heading">{onShift ? label('On shift', 'في الوردية') : label('Not clocked in', 'لم يتم تسجيل الحضور')}</Text>
            <Text tone="muted">{onShift ? `${label('Site', 'الموقف')} ${shortRef(siteId)}` : label('Scan the site code to start your shift.', 'امسح رمز الموقف لبدء ورديتك.')}</Text>
          </View>
        </View>
        {due && <Stat large label={`${label('Cash due for', 'النقد المستحق عن')} ${due.shiftDay}`} value={money(due.total, language)} />}
      </Panel>

      <Section title={onShift ? label('Clock out', 'سجل الانصراف') : label('Clock in', 'سجل الحضور')} hint={onShift ? label('Scan the site code again to end the shift.', 'امسح رمز الموقف مرة أخرى لإنهاء الوردية.') : undefined}>
        <Panel>
          <Button kind="secondary" icon="qr-code-outline" disabled={busy} label={label('Scan the site code', 'امسح رمز الموقف')} onPress={() => setCamera(true)} />
          <Field label={label('Site code', 'رمز الموقف')} value={siteCode} onChangeText={setSiteCode} editable={!busy}
            hint={siteCode.trim() ? label('Code ready.', 'الرمز جاهز.') : label('Filled in by the scan, or paste it here.', 'يُملأ بالمسح، أو الصقه هنا.')} />
          {onShift ? (
            <Button kind="danger" icon="log-out-outline" busy={busy} disabled={!siteCode.trim()} label={label('Clock out', 'سجل الانصراف')} onPress={() => void run(async () => {
              await client.clockOut(siteCode.trim());
              setSiteCode('');
              setSiteId(undefined);
              setDue(undefined);
            })} />
          ) : (
            <Button icon="log-in-outline" busy={busy} disabled={!siteCode.trim()} label={label('Clock in', 'سجل الحضور')} onPress={() => void run(async () => {
              const bound = await client.clockIn(siteCode.trim());
              setSiteCode('');
              setSiteId(bound.siteId);
              await refreshShift();
            })} />
          )}
        </Panel>
      </Section>

      {due && (
        <Section title={label('Payments today', 'مدفوعات اليوم')}>
          {due.payments.length === 0 ? (
            <Text tone="muted">{label('No payments yet today.', 'لا توجد مدفوعات اليوم بعد.')}</Text>
          ) : (
            <List>
              {due.payments.map(payment => (
                <Row key={payment.paymentId} title={`${label('Ticket', 'تذكرة')} ${shortRef(payment.ticketId)}`}
                  leading={<Badge icon={payment.method === 'cash' ? 'cash-outline' : 'phone-portrait-outline'} />}
                  trailing={<View style={{ alignItems: 'flex-end', gap: 4 }}><Text variant="label">{money(payment.amount, language)}</Text><Pill label={({ cash: label('Cash', 'نقدًا'), app: label('In the app', 'بالتطبيق'), correction: label('Correction', 'تصحيح') } as Record<string, string>)[payment.method] ?? payment.method} /></View>} />
              ))}
            </List>
          )}
        </Section>
      )}
      <CameraSheet visible={camera} title={label('Scan the site code', 'امسح رمز الموقف')} capture={{ kind: 'code', onCode: setSiteCode }} onClose={() => setCamera(false)} />
    </Page>
  );
}
