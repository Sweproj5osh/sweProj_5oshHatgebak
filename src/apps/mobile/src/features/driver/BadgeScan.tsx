import type { AttendantBadge, DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { driverError } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { Language } from '../../registry';
import { CameraCapture } from './CameraCapture';

/**
 * The attendant's badge (FR2.7): scan the QR code on the badge, or paste its text, and the server says whether the
 * licence is live, where the attendant is posted and their name. The badge itself names nobody; everything shown is
 * the server's answer at the moment of the scan.
 */
export function BadgeScan({ client, language }: { client: Pick<DriverClient, 'badge'>; language: Language }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [code, setCode] = useState('');
  const [badge, setBadge] = useState<AttendantBadge>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function check(text: string) {
    setBusy(true);
    setNotice('');
    setBadge(undefined);
    try {
      setBadge(await client.badge(text.trim()));
    } catch (error) {
      setNotice(driverError(error));
    } finally {
      setBusy(false);
    }
  }

  const state = (badge: AttendantBadge): string => {
    switch (badge.licenceState) {
      case 'valid':
        return label('Licensed attendant', 'سايس مرخّص');
      case 'suspended':
        return label('Licence SUSPENDED', 'الرخصة موقوفة');
      case 'revoked':
        return label('Licence REVOKED', 'الرخصة ملغاة');
      case null:
        return label('NO licence on record', 'لا توجد رخصة مسجلة');
    }
  };

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>{label('Check a badge', 'تحقق من شارة')}</Text>
      <Text>{label('Scan the code on the attendant\'s badge before you hand over anything.', 'امسح الرمز على شارة السايس قبل أن تدفع أي شيء.')}</Text>
      <CameraCapture capture={{ kind: 'code', onCode: (text) => { setCode(text); void check(text); } }} language={language} disabled={busy} />
      <View>
        <Text>{label('Badge code', 'رمز الشارة')}</Text>
        <TextInput accessibilityLabel={label('Badge code', 'رمز الشارة')} style={styles.input} autoCorrect={false} value={code} onChangeText={setCode} editable={!busy} />
      </View>
      <Button label={label('Check', 'تحقق')} disabled={busy || !code.trim()} onPress={() => void check(code)} />
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {badge && (
        <View style={{ gap: 4 }}>
          <Text style={{ fontWeight: '600' }}>{state(badge)}</Text>
          <Text>{label('Name', 'الاسم')}: {badge.displayName ?? label('not on record', 'غير مسجل')}</Text>
          <Text>{label('Posted at', 'مكان العمل')}: {badge.siteId ?? label('nowhere', 'لا مكان')}{badge.zoneId === null ? '' : ` · ${badge.zoneId}`}</Text>
        </View>
      )}
    </>
  );
}
