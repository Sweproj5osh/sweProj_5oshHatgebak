import { useEffect, useState } from 'react';
import { staffError, type WalkInCar } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Button, CameraSheet, Empty, Field, labeller, money, Notice, Page, Panel, Pill, shortRef, Step, Text, useRun } from '../../ui';
import { staffClient } from '../staff/staff-session';
import { useShift } from './shift';

/**
 * The assisted ticket (task D5) for a driver without a phone: the plate, then the entry code to open; later the exit
 * code to close. The ticket opens at the site the session is bound to; the fee shown is the server's.
 */
export function AssistedTicket({ token, language, focused }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const { siteId, refreshShift } = useShift(client);
  const [plate, setPlate] = useState('');
  const [walkIn, setWalkIn] = useState<WalkInCar>();
  const [entryCode, setEntryCode] = useState('');
  const [exitCode, setExitCode] = useState('');
  const [assistedTicketId, setAssistedTicketId] = useState('');
  const [owed, setOwed] = useState(0);
  const [camera, setCamera] = useState<'entry' | 'exit'>();

  useEffect(() => {
    if (focused) void run(async () => { await refreshShift(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  return (
    <Page>
      <Text tone="muted">{label('For a driver without a phone: the plate, then the entry code.', 'لسائق بدون هاتف: اللوحة ثم رمز الدخول.')}</Text>
      {siteId === undefined && !busy && <Notice notice={{ tone: 'info', text: label('Clock in on the Shift tab first: the ticket opens at your site.', 'سجل الحضور من تبويب الوردية أولًا: تُفتح التذكرة في موقفك.') }} />}
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      {owed > 0 && (
        <Panel tone="danger">
          <Text variant="bodyStrong" tone="danger">{label(`This car owes ${money(owed, language)} from earlier parking: collect it now.`, `هذه السيارة عليها ${money(owed, language)} من ركن سابق: حصّلها الآن.`)}</Text>
        </Panel>
      )}

      <Step number={1} title={label('Find the car', 'ابحث عن السيارة')} done={walkIn !== undefined}>
        <Panel>
          <Field label={label('Plate in Latin letters and digits', 'اللوحة بالحروف اللاتينية والأرقام')} autoCapitalize="characters" value={plate} editable={!busy}
            onChangeText={setPlate} />
          {walkIn && <Pill tone="success" icon="checkmark" label={`${label('Car reference', 'معرف السيارة')} ${shortRef(walkIn.carRef)}`} />}
          <Button kind="secondary" icon="search-outline" disabled={busy || !plate.trim()} label={label('Find the car', 'ابحث عن السيارة')} onPress={() => void run(async () => setWalkIn(await client.walkInCar(plate.trim())))} />
        </Panel>
      </Step>

      <Step number={2} title={label('Open the ticket', 'افتح التذكرة')} done={assistedTicketId !== ''}>
        <Panel>
          <Button kind="secondary" icon="qr-code-outline" disabled={busy} label={label('Scan the entry code', 'امسح رمز الدخول')} onPress={() => setCamera('entry')} />
          <Field label={label('Entry code', 'رمز الدخول')} value={entryCode} onChangeText={setEntryCode} editable={!busy} />
          <Button icon="hand-left-outline" busy={busy} disabled={siteId === undefined || walkIn === undefined || !entryCode.trim()} label={label('Open assisted ticket', 'افتح تذكرة بمساعدة')} onPress={() => void run(async () => {
            if (siteId === undefined || walkIn === undefined) return;
            const ticket = await client.openAssistedTicket({ siteId, carRef: walkIn.carRef, driverRef: walkIn.driverRef, entryCode: entryCode.trim(), photoId: '' });
            setAssistedTicketId(ticket.ticketId);
            setEntryCode('');
            setOwed(ticket.owedByCar);
            return `${label('Ticket opened', 'تم فتح التذكرة')} ${ticket.ticketId}`;
          })} />
        </Panel>
      </Step>

      <Step number={3} title={label('Close it when the car leaves', 'أغلقها عند مغادرة السيارة')}>
        <Panel>
          <Field label={label('Ticket to close', 'التذكرة المطلوب إغلاقها')} value={assistedTicketId} onChangeText={setAssistedTicketId} editable={!busy} />
          <Button kind="secondary" icon="qr-code-outline" disabled={busy} label={label('Scan the exit code', 'امسح رمز الخروج')} onPress={() => setCamera('exit')} />
          <Field label={label('Exit code', 'رمز الخروج')} value={exitCode} onChangeText={setExitCode} editable={!busy} />
          <Button icon="checkmark" busy={busy} disabled={walkIn === undefined || !assistedTicketId.trim() || !exitCode.trim()} label={label('Close assisted ticket', 'أغلق التذكرة')} onPress={() => void run(async () => {
            if (walkIn === undefined) return;
            const closed = await client.closeAssistedTicket({ ticketId: assistedTicketId.trim(), carRef: walkIn.carRef, exitCode: exitCode.trim(), photoId: '' });
            setExitCode('');
            return `${label('Closed. Fee', 'تم الإغلاق. الرسوم')} ${money(closed.fee, language)}`;
          })} />
        </Panel>
      </Step>

      <CameraSheet visible={camera !== undefined} title={camera === 'exit' ? label('Scan the exit code', 'امسح رمز الخروج') : label('Scan the entry code', 'امسح رمز الدخول')}
        capture={{ kind: 'code', onCode: code => (camera === 'exit' ? setExitCode(code) : setEntryCode(code)) }} onClose={() => setCamera(undefined)} />
    </Page>
  );
}
