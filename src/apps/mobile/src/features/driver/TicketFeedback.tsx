import type { DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { driverError } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { Language } from '../../registry';
import { CameraCapture } from './CameraCapture';

const STARS = [1, 2, 3, 4, 5] as const;

/**
 * What a driver can do about a closed ticket besides paying: rate the attendant once the ticket is paid (FR2.16), and
 * report misconduct with a photo in one action, from the ticket, without facing the attendant (FR2.11, SR21).
 */
export function TicketFeedback({ client, ticketId, paid, language }: { client: Pick<DriverClient, 'rate' | 'attachPhoto' | 'reportMisconduct'>; ticketId: string; paid: boolean; language: Language }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [stars, setStars] = useState<number>();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ content: string; contentType: 'image/jpeg' }>();
  const [reported, setReported] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(driverError(error));
    } finally {
      setBusy(false);
    }
  }

  const rate = (value: number) => run(async () => setStars(await client.rate(ticketId, value)));
  const report = () => run(async () => {
    const photoId = photo === undefined ? undefined : await client.attachPhoto(photo);
    await client.reportMisconduct(ticketId, text.trim(), photoId);
    setReported(true);
  });

  return (
    <View style={{ gap: 8 }}>
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {paid && (
        <>
          <Text>{label('Rate the attendant', 'قيّم السايس')}</Text>
          {stars === undefined
            ? <View style={{ flexDirection: 'row', gap: 6 }}>{STARS.map((value) => <Button key={value} label={'★'.repeat(value)} disabled={busy} onPress={() => void rate(value)} />)}</View>
            : <Text>{label('Thank you. Your rating', 'شكرًا. تقييمك')}: {'★'.repeat(stars)}</Text>}
        </>
      )}
      <Text>{label('Report misconduct (overcharging, no badge)', 'بلّغ عن مخالفة (زيادة في السعر، بدون شارة)')}</Text>
      {reported
        ? <Text>{label('Report sent to the committee of this district.', 'تم إرسال البلاغ إلى لجنة هذه المنطقة.')}</Text>
        : (
          <>
            <TextInput accessibilityLabel={label('What happened', 'ماذا حدث')} style={styles.input} multiline value={text} onChangeText={setText} editable={!busy} />
            <CameraCapture capture={{ kind: 'photo', onPhoto: setPhoto }} language={language} disabled={busy} />
            {photo && <Text>{label('Photo attached.', 'تم إرفاق الصورة.')}</Text>}
            <Button label={label('Send the report', 'أرسل البلاغ')} disabled={busy || !text.trim()} onPress={() => void report()} />
          </>
        )}
    </View>
  );
}
