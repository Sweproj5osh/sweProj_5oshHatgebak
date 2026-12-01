import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createStaffClient, staffError, type CashDue, type CashList, type StaffClient, type StaffDeposit, type WalkInCar } from '@5osh-hatgebak/shared-client/staff/staff-client';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';

type Page = 'shift' | 'cash' | 'assisted' | 'deposits';
type Scan = 'site' | 'entry' | 'exit';

/**
 * Attendant mode (task D5, the team work plan): clock in and out by scanning the site code, the live list of cars parked
 * and cars waiting to pay cash, the one-tap cash tick, the assisted ticket for a driver without a phone, and the cash
 * deposit with its receipt. The screen shows what the server answers and decides nothing itself (Rule A); every write
 * goes through the shared client, which keeps the request id until the server answers (Rule H) and saves nothing on the
 * phone (ADR-09).
 */
export function AttendantHome({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createStaffClient(fetchHandle(address), token, randomUUID) : undefined), [address, token]);
  return client ? <AttendantScreens client={client} language={language} /> : <Text>Server address required.</Text>;
}

function AttendantScreens({ client, language }: { client: StaffClient; language: ScreenProps['language'] }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [page, setPage] = useState<Page>('shift');
  const [siteId, setSiteId] = useState<string>();
  const [siteCode, setSiteCode] = useState('');
  const [due, setDue] = useState<CashDue>();
  const [list, setList] = useState<CashList>();
  const [plate, setPlate] = useState('');
  const [walkIn, setWalkIn] = useState<WalkInCar>();
  const [entryCode, setEntryCode] = useState('');
  const [exitCode, setExitCode] = useState('');
  const [assistedTicketId, setAssistedTicketId] = useState('');
  const [assistedNotice, setAssistedNotice] = useState('');
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState<StaffDeposit>();
  const [deposits, setDeposits] = useState<readonly StaffDeposit[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [camera, setCamera] = useState<Scan>();
  const scanning = useRef(false);
  const [permission, requestCamera] = useCameraPermissions();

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

  /** The server says where the session is bound: cash due answers the site, or "not clocked in". */
  async function refreshShift() {
    try {
      const today = await client.cashDue();
      setDue(today);
      setSiteId(today.siteId);
    } catch (error) {
      if (staffError(error) !== 'not clocked in') throw error;
      setDue(undefined);
      setSiteId(undefined);
    }
  }

  async function refreshCash() {
    if (siteId === undefined) {
      setList(undefined);
      return;
    }
    setList(await client.cashList(siteId));
  }

  useEffect(() => {
    void run(refreshShift);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);

  function go(next: Page) {
    setPage(next);
    setCamera(undefined);
    setNotice('');
    if (next === 'shift') void run(refreshShift);
    if (next === 'cash') void run(refreshCash);
    if (next === 'deposits') void run(async () => setDeposits(await client.ownDeposits()));
  }

  const fields = (name: string, value: string, change: (text: string) => void, keyboard: 'default' | 'numeric' = 'default') => (
    <View>
      <Text>{name}</Text>
      <TextInput accessibilityLabel={name} style={styles.input} autoCorrect={false} keyboardType={keyboard} value={value} onChangeText={change} editable={!busy} />
    </View>
  );
  const action = (name: string, work: () => Promise<void>, disabled = false) => <Button label={name} disabled={busy || disabled} onPress={() => void run(work)} />;
  const scanner = (target: Scan, onCode: (code: string) => void) => (
    <>
      {action(camera === target ? label('Hide camera', 'أخف الكاميرا') : label('Scan code', 'امسح الرمز'), async () => {
        if (camera === target) {
          setCamera(undefined);
          return;
        }
        const granted = permission?.granted || (await requestCamera()).granted;
        if (!granted) {
          setNotice(label('Camera permission denied. Enter the code below.', 'تم رفض إذن الكاميرا. أدخل الرمز أدناه.'));
          return;
        }
        scanning.current = true;
        setCamera(target);
      })}
      {camera === target && (
        <CameraView
          style={{ height: 240 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (!scanning.current) return;
            scanning.current = false;
            setCamera(undefined);
            onCode(data);
          }}
        />
      )}
    </>
  );
  const navigation: { page: Page; title: string }[] = [
    { page: 'shift', title: label('My shift', 'ورديتي') },
    { page: 'cash', title: label('Cars and cash', 'السيارات والنقد') },
    { page: 'assisted', title: label('Assisted ticket', 'تذكرة بمساعدة') },
    { page: 'deposits', title: label('Deposits', 'الإيداعات') },
  ];
  const whole = (text: string) => /^\d+$/.test(text.trim());

  return (
    <>
      {navigation
        .filter((item) => item.page !== page)
        .map((item) => <Button key={item.page} label={item.title} disabled={busy} onPress={() => go(item.page)} />)}
      <Text accessibilityRole="header" style={styles.heading}>
        {navigation.find((item) => item.page === page)?.title}
      </Text>
      <Text>{siteId === undefined ? label('Not clocked in.', 'لم يتم تسجيل الحضور.') : label('Clocked in at', 'مسجل الحضور في') + ' ' + siteId}</Text>
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}

      {page === 'shift' && (
        <>
          {scanner('site', setSiteCode)}
          {fields(label('Site code', 'رمز الموقف'), siteCode, setSiteCode)}
          {siteId === undefined
            ? action(label('Clock in', 'سجل الحضور'), async () => {
                const bound = await client.clockIn(siteCode.trim());
                setSiteCode('');
                setSiteId(bound.siteId);
                await refreshShift();
              }, !siteCode.trim())
            : action(label('Clock out', 'سجل الانصراف'), async () => {
                await client.clockOut(siteCode.trim());
                setSiteCode('');
                setSiteId(undefined);
                setDue(undefined);
                setList(undefined);
              }, !siteCode.trim())}
          {due && (
            <>
              <Text>
                {label('Cash due for', 'النقد المستحق عن')} {due.shiftDay}: {due.total} EGP
              </Text>
              {due.payments.map((payment) => (
                <Text key={payment.paymentId}>
                  {payment.ticketId} · {payment.method} · {payment.amount} EGP
                </Text>
              ))}
            </>
          )}
        </>
      )}

      {page === 'cash' && (
        <>
          {action(label('Refresh', 'تحديث'), refreshCash, siteId === undefined)}
          <Text>{label('Parked now', 'متوقفة الآن')}</Text>
          {list?.openTickets.length === 0 && <Text>{label('No open tickets.', 'لا توجد تذاكر مفتوحة.')}</Text>}
          {list?.openTickets.map((ticket) => (
            <Text key={ticket.ticketId}>
              {ticket.ticketId} · {new Date(ticket.openedAt).toLocaleTimeString(language)}
            </Text>
          ))}
          <Text>{label('Waiting to pay cash', 'في انتظار الدفع نقدا')}</Text>
          {list?.awaitingCash.length === 0 && <Text>{label('Nobody is waiting to pay.', 'لا أحد ينتظر الدفع.')}</Text>}
          {list?.awaitingCash.map(({ ticket, plate: shownPlate }) => (
            <View key={ticket.ticketId} style={{ gap: 8 }}>
              <Text>
                {shownPlate} · {ticket.fee ?? '—'} EGP
              </Text>
              {action(label('Paid in cash', 'دفع نقدا'), async () => {
                await client.tickCash(ticket.ticketId);
                await refreshCash();
                await refreshShift();
              })}
            </View>
          ))}
        </>
      )}

      {page === 'assisted' && (
        <>
          <Text>{label('For a driver without a phone: the plate, then the entry code.', 'لسائق بدون هاتف: اللوحة ثم رمز الدخول.')}</Text>
          {fields(label('Plate in Latin letters and digits', 'اللوحة بالحروف اللاتينية والأرقام'), plate, setPlate)}
          {action(label('Find the car', 'ابحث عن السيارة'), async () => setWalkIn(await client.walkInCar(plate.trim())), !plate.trim())}
          {walkIn && <Text>{label('Car reference', 'معرف السيارة')}: {walkIn.carRef}</Text>}
          {scanner('entry', setEntryCode)}
          {fields(label('Entry code', 'رمز الدخول'), entryCode, setEntryCode)}
          {action(label('Open assisted ticket', 'افتح تذكرة بمساعدة'), async () => {
            if (siteId === undefined || walkIn === undefined) return;
            const ticket = await client.openAssistedTicket({ siteId, carRef: walkIn.carRef, driverRef: walkIn.driverRef, entryCode: entryCode.trim(), photoId: '' });
            setAssistedTicketId(ticket.ticketId);
            setEntryCode('');
            const owed = ticket.owedByCar > 0
              ? ' · ' + label(`This car owes ${ticket.owedByCar} EGP from earlier parking: collect it now.`, `هذه السيارة عليها ${ticket.owedByCar} جنيه من ركن سابق: حصّلها الآن.`)
              : '';
            setAssistedNotice(label('Ticket opened', 'تم فتح التذكرة') + ' ' + ticket.ticketId + owed);
          }, siteId === undefined || walkIn === undefined || !entryCode.trim())}
          {fields(label('Ticket to close', 'التذكرة المطلوب إغلاقها'), assistedTicketId, setAssistedTicketId)}
          {scanner('exit', setExitCode)}
          {fields(label('Exit code', 'رمز الخروج'), exitCode, setExitCode)}
          {action(label('Close assisted ticket', 'أغلق التذكرة'), async () => {
            if (walkIn === undefined) return;
            const closed = await client.closeAssistedTicket({ ticketId: assistedTicketId.trim(), carRef: walkIn.carRef, exitCode: exitCode.trim(), photoId: '' });
            setExitCode('');
            setAssistedNotice(label('Closed. Fee', 'تم الإغلاق. الرسوم') + ' ' + (closed.fee ?? '—') + ' EGP');
          }, walkIn === undefined || !assistedTicketId.trim() || !exitCode.trim())}
          {assistedNotice !== '' && <Text accessibilityLiveRegion="polite">{assistedNotice}</Text>}
        </>
      )}

      {page === 'deposits' && (
        <>
          {fields(label('Amount handed over, in whole pounds', 'المبلغ المسلم بالجنيه'), amount, setAmount, 'numeric')}
          {action(label('Record deposit', 'سجل الإيداع'), async () => {
            const recorded = await client.recordDeposit(Number(amount.trim()));
            setAmount('');
            setReceipt(recorded);
            setDeposits(await client.ownDeposits());
          }, siteId === undefined || !whole(amount))}
          {receipt && (
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="header">{label('Receipt', 'الإيصال')} {receipt.receiptNumber}</Text>
              <Text>{receipt.receiptText}</Text>
            </View>
          )}
          <Text>{label('My deposits', 'إيداعاتي')}</Text>
          {deposits.length === 0 && <Text>{label('No deposits yet.', 'لا توجد إيداعات بعد.')}</Text>}
          {deposits.map((deposit) => (
            <Button key={deposit.depositId} disabled={busy} label={`${deposit.receiptNumber} · ${deposit.amount} EGP · ${deposit.state}`} onPress={() => setReceipt(deposit)} />
          ))}
        </>
      )}
    </>
  );
}
