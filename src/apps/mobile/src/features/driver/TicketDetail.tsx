import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { driverError, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { PaymentStatus } from '@5osh-hatgebak/shared-client/scanning/ticket-scan-api';
import { Button, CameraSheet, Field, Icon, labeller, money, moment, Notice, Panel, Pill, Plate, Section, space, Stat, Text, useLanguage, useRun, useTheme } from '../../ui';
import { paymentWord } from './words';

const STARS = [1, 2, 3, 4, 5] as const;

/**
 * A closed ticket: the fee the server froze, paying in the app, the receipt, and what a driver can do besides paying:
 * rate the attendant once the ticket is paid (FR2.16), and report misconduct with a photo from the ticket, without
 * facing the attendant (FR2.11, SR21).
 */
export function TicketDetail({ client, ticket, onChanged }: {
  client: DriverClient; ticket: { ticketId: string; paymentStatus: PaymentStatus; fee: number | undefined }; onChanged: () => Promise<void>;
}) {
  const language = useLanguage();
  const label = labeller(language);
  const theme = useTheme();
  const { busy, notice, setNotice, run } = useRun(driverError);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<DriverClient['receipt']>>>();
  const [stars, setStars] = useState<number>();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ content: string; contentType: 'image/jpeg' }>();
  const [camera, setCamera] = useState(false);
  const [reported, setReported] = useState(false);
  const status = paymentWord(ticket.paymentStatus, language);
  const paid = ticket.paymentStatus === 'paid';

  return (
    <View style={{ gap: space.xl }}>
      <Panel>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md }}>
          <Stat large label={label('Fee', 'الرسوم')} value={money(ticket.fee, language)} />
          <Pill label={status.text} tone={status.tone} />
        </View>
        <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
        {ticket.paymentStatus === 'unpaid' && (
          <Button icon="phone-portrait-outline" busy={busy} label={label('Pay in the app', 'ادفع في التطبيق')} onPress={() => void run(async () => {
            const answer = await client.pay(ticket.ticketId);
            setNotice({ tone: answer.payment.state === 'paid' ? 'success' : 'info', text: answer.message ?? answer.payment.state });
            await onChanged();
          })} />
        )}
        <Button kind="secondary" icon="receipt-outline" disabled={busy} label={label('Show the receipt', 'اعرض الإيصال')} onPress={() => void run(async () => setReceipt(await client.receipt(ticket.ticketId)))} />
      </Panel>

      {receipt && (
        <Section title={label('Receipt', 'الإيصال')}>
          <Panel>
            <Plate plate={receipt.plate} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
              <Stat label={label('Parked from', 'من')} value={moment(receipt.openedAt, language)} />
              <Stat label={label('Until', 'حتى')} value={moment(receipt.closedAt, language)} />
              <Stat label={label('Fee', 'الرسوم')} value={money(receipt.fee, language)} />
            </View>
            <Text variant="caption" tone="faint">{label('Times and fee from the server.', 'الأوقات والرسوم من الخادم.')}</Text>
          </Panel>
        </Section>
      )}

      {paid && (
        <Section title={label('Rate the attendant', 'قيّم السايس')} hint={stars === undefined ? label('One tap sends your rating. One rating per paid ticket.', 'لمسة واحدة ترسل تقييمك. تقييم واحد لكل تذكرة مدفوعة.') : undefined}>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {STARS.map(value => (
              <Pressable key={value} accessibilityRole="button" accessibilityLabel={label(`${value} of 5`, `${value} من 5`)} disabled={busy || stars !== undefined}
                onPress={() => void run(async () => setStars(await client.rate(ticket.ticketId, value)))}
                style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: pressed ? theme.sunken : 'transparent' })}>
                <Icon name={stars !== undefined && value <= stars ? 'star' : 'star-outline'} size={34} color={stars !== undefined && value <= stars ? theme.warning : theme.inkFaint} />
              </Pressable>
            ))}
          </View>
          {stars !== undefined && <Text tone="success">{label('Thank you. Your rating is sent.', 'شكرًا. تم إرسال تقييمك.')}</Text>}
        </Section>
      )}

      <Section title={label('Report misconduct', 'بلّغ عن مخالفة')} hint={label('Overcharging, no badge, anything wrong. It goes to the committee of this district, not to the attendant.', 'زيادة في السعر، أو بدون شارة، أو أي مخالفة. يصل البلاغ إلى لجنة المنطقة، لا إلى السايس.')}>
        {reported ? (
          <Panel tone="success">
            <Text tone="success" variant="bodyStrong">{label('Report sent to the committee of this district.', 'تم إرسال البلاغ إلى لجنة هذه المنطقة.')}</Text>
          </Panel>
        ) : (
          <Panel>
            <Field multiline autoCapitalize="sentences" label={label('What happened', 'ماذا حدث')} value={text} onChangeText={setText} editable={!busy} />
            {photo ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Pill icon="camera-outline" tone="success" label={label('Photo attached', 'تم إرفاق الصورة')} />
                <Button kind="quiet" compact label={label('Remove', 'إزالة')} onPress={() => setPhoto(undefined)} />
              </View>
            ) : (
              <Button kind="secondary" icon="camera-outline" disabled={busy} label={label('Add a photo', 'أضف صورة')} onPress={() => setCamera(true)} />
            )}
            <Button kind="secondary" icon="flag-outline" busy={busy} disabled={!text.trim()} label={label('Send the report', 'أرسل البلاغ')} onPress={() => void run(async () => {
              const photoId = photo === undefined ? undefined : await client.attachPhoto(photo);
              await client.reportMisconduct(ticket.ticketId, text.trim(), photoId);
              setReported(true);
            })} />
          </Panel>
        )}
      </Section>
      <CameraSheet visible={camera} title={label('Photo for the report', 'صورة للبلاغ')} capture={{ kind: 'photo', onPhoto: setPhoto }} onClose={() => setCamera(false)} />
    </View>
  );
}
