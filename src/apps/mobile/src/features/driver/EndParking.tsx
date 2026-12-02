import { useState } from 'react';
import { driverError, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import { Button, CameraSheet, Field, labeller, Notice, Sheet, Text, useLanguage, useRun } from '../../ui';

type Closed = Awaited<ReturnType<DriverClient['close']>>;

/**
 * Ending a stay: the exit code scanned (or typed), then one tap to close the ticket. The fee and the times are the
 * server's; the screen shows them when it answers.
 */
export function EndParking({ client, ticketId, place, onClosed }: { client: DriverClient; ticketId: string; place: string; onClosed: (ticket: Closed) => Promise<void> }) {
  const label = labeller(useLanguage());
  const { busy, notice, setNotice, run } = useRun(driverError);
  const [stage, setStage] = useState<'idle' | 'camera' | 'sheet'>('idle');
  const [code, setCode] = useState('');
  return (
    <>
      <Button icon="qr-code-outline" label={label('End parking', 'إنهاء الركن')} onPress={() => { setCode(''); setNotice(undefined); setStage('camera'); }} />
      <CameraSheet visible={stage === 'camera'} title={label('Scan the exit code', 'امسح رمز الخروج')}
        capture={{ kind: 'code', onCode: setCode }} onClose={() => setStage('sheet')} />
      <Sheet visible={stage === 'sheet'} title={label('End parking', 'إنهاء الركن')} onClose={() => setStage('idle')}>
        <Text tone="muted">{place}</Text>
        <Field label={label('Exit code', 'رمز الخروج')} value={code} onChangeText={setCode} editable={!busy}
          hint={code.trim() ? label('Code ready. Close the ticket to see the fee.', 'الرمز جاهز. أغلق التذكرة لترى الرسوم.') : label('Scan the code the attendant shows you, or paste it here.', 'امسح الرمز الذي يعرضه السايس، أو الصقه هنا.')} />
        <Notice notice={notice} />
        <Button icon="checkmark" busy={busy} disabled={!code.trim()} label={label('Close the ticket', 'أغلق التذكرة')} onPress={() => void run(async () => {
          const closed = await client.close(ticketId, code.trim());
          setCode('');
          setStage('idle');
          await onClosed(closed);
        })} />
        <Button kind="secondary" icon="qr-code-outline" label={label('Scan again', 'امسح مرة أخرى')} disabled={busy} onPress={() => setStage('camera')} />
      </Sheet>
    </>
  );
}
