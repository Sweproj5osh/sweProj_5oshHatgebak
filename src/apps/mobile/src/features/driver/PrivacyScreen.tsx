import { useState } from 'react';
import { driverError } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { ScreenProps } from '../../registry';
import { Button, Empty, Field, labeller, Notice, Page, Panel, Section, Text, useRun } from '../../ui';
import { driverClient } from './driver-session';

/** What the app sends and why, and the request to erase the driver's personal data, confirmed in a second tap. */
export function PrivacyScreen({ token, language }: ScreenProps) {
  const client = driverClient(token);
  const label = labeller(language);
  const { busy, notice, run } = useRun(driverError);
  const [personId, setPersonId] = useState('');
  const [confirmErase, setConfirmErase] = useState(false);
  const [erased, setErased] = useState(false);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  if (erased) return <Page><Empty icon="shield-checkmark-outline" title={label('Erasure complete', 'تم الحذف')} body={label('Sign out to end this session.', 'سجل الخروج لإنهاء الجلسة.')} /></Page>;
  return (
    <Page>
      <Section title={label('What we send', 'ما نرسله')}>
        <Panel>
          <Text>{label('We send your phone number to sign in, your plate to manage parking tickets, and your location when you search for nearby parking. You can request erasure of your personal data.', 'نرسل رقم هاتفك لتسجيل الدخول ولوحة سيارتك لإدارة التذاكر وموقعك عند البحث عن موقف قريب. يمكنك طلب حذف بياناتك الشخصية.')}</Text>
        </Panel>
      </Section>
      <Section title={label('Erase my personal data', 'احذف بياناتي الشخصية')}>
        <Panel tone={confirmErase ? 'danger' : 'plain'}>
          <Field label={label('Your account reference', 'معرف حسابك')} value={personId} editable={!busy} onChangeText={value => { setPersonId(value); setConfirmErase(false); }} />
          {confirmErase && <Text variant="bodyStrong" tone="danger">{label('This cannot be undone. Tap again to confirm.', 'لا يمكن التراجع عن ذلك. اضغط مرة أخرى للتأكيد.')}</Text>}
          <Notice notice={notice} />
          {confirmErase
            ? <>
                <Button kind="danger" icon="trash-outline" busy={busy} label={label('Confirm erasure', 'أكد حذف البيانات')} onPress={() => void run(async () => { await client.erase(personId.trim()); setErased(true); })} />
                <Button kind="secondary" disabled={busy} label={label('Keep my data', 'احتفظ ببياناتي')} onPress={() => setConfirmErase(false)} />
              </>
            : <Button kind="secondary" icon="trash-outline" label={label('Request erasure', 'اطلب حذف البيانات')} disabled={!personId.trim() || busy} onPress={() => setConfirmErase(true)} />}
        </Panel>
      </Section>
    </Page>
  );
}
