import { useState } from 'react';
import { View } from 'react-native';
import { driverError, type AttendantBadge } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, CameraSheet, Empty, Field, labeller, Notice, Page, Panel, Row, List, space, Text, useRun } from '../../ui';
import { driverClient } from './driver-session';

/**
 * The attendant's badge (FR2.7): scan the QR code on the badge, or paste its text, and the server says whether the
 * licence is live, where the attendant is posted and their name. The badge itself names nobody; everything shown is
 * the server's answer at the moment of the scan.
 */
export function BadgeScan({ token, language }: ScreenProps) {
  const client = driverClient(token);
  const label = labeller(language);
  const { busy, notice, run } = useRun(driverError);
  const [code, setCode] = useState('');
  const [badge, setBadge] = useState<AttendantBadge>();
  const [camera, setCamera] = useState(false);
  const [typing, setTyping] = useState(false);

  if (!client) return <Page><Empty icon="lan-disconnect" title="Server address required." /></Page>;
  const check = (text: string) => run(async () => {
    setBadge(undefined);
    setBadge(await client.badge(text.trim()));
  });

  const verdict = badge && {
    valid: { tone: 'success' as const, icon: 'shield-check-outline' as const, text: label('Licensed attendant', 'سايس مرخّص') },
    suspended: { tone: 'danger' as const, icon: 'shield-alert-outline' as const, text: label('Licence suspended', 'الرخصة موقوفة') },
    revoked: { tone: 'danger' as const, icon: 'shield-alert-outline' as const, text: label('Licence revoked', 'الرخصة ملغاة') },
    none: { tone: 'danger' as const, icon: 'shield-alert-outline' as const, text: label('No licence on record', 'لا توجد رخصة مسجلة') },
  }[badge.licenceState ?? 'none'];

  return (
    <Page>
      <Panel>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Badge icon="card-account-details-outline" tone="accent" size={48} />
          <Text tone="muted" style={{ flex: 1 }}>{label('Scan the code on the attendant\'s badge before you hand over anything.', 'امسح الرمز على شارة السايس قبل أن تدفع أي شيء.')}</Text>
        </View>
        <Button icon="qrcode-scan" disabled={busy} label={label('Scan the badge', 'امسح الشارة')} onPress={() => setCamera(true)} />
        {!typing && <Button kind="quiet" label={label('Type the badge code instead', 'اكتب رمز الشارة بدلًا من ذلك')} onPress={() => setTyping(true)} />}
        {typing && (
          <>
            <Field label={label('Badge code', 'رمز الشارة')} value={code} onChangeText={setCode} editable={!busy} />
            <Button kind="secondary" busy={busy} disabled={!code.trim()} label={label('Check', 'تحقق')} onPress={() => void check(code)} />
          </>
        )}
      </Panel>
      <Notice notice={notice} />
      {badge && verdict && (
        <Panel tone={verdict.tone}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Badge icon={verdict.icon} tone={verdict.tone} size={52} />
            <Text variant="title" tone={verdict.tone} style={{ flex: 1 }}>{verdict.text}</Text>
          </View>
          <List>
            <Row title={badge.displayName ?? label('Not on record', 'غير مسجل')} subtitle={label('Name', 'الاسم')} />
            <Row title={badge.siteId ?? label('Nowhere', 'لا مكان')} subtitle={badge.zoneId === null ? label('Posted at', 'مكان العمل') : `${label('Posted at', 'مكان العمل')} · ${label('zone', 'النطاق')} ${badge.zoneId}`} />
          </List>
        </Panel>
      )}
      <CameraSheet visible={camera} title={label('Scan the badge', 'امسح الشارة')} capture={{ kind: 'code', onCode: text => { setCode(text); void check(text); } }} onClose={() => setCamera(false)} />
    </Page>
  );
}
