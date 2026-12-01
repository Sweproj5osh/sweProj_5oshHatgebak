import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { getCurrentPositionAsync, requestForegroundPermissionsAsync } from 'expo-location';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { NearbyMap } from './NearbyMap';
import { BadgeScan } from './BadgeScan';
import { Notifications } from './Notifications';
import { PlateKeypad } from './PlateKeypad';
import { TicketFeedback } from './TicketFeedback';
import { createDriverClient, driverError, siteFromCode, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';

type Client = DriverClient;
type Answer<Method extends keyof Client> = Awaited<ReturnType<Client[Method]>>;
type Page = 'nearby' | 'cars' | 'tickets' | 'badge' | 'alerts' | 'privacy';

export function DriverHome({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => address ? createDriverClient(fetchHandle(address), token, randomUUID) : undefined, [address, token]);
  return client ? <DriverScreens client={client} language={language} /> : <Text>Server address required.</Text>;
}

// This local preview has no session and cannot reach the server.
const previewUnavailable = async (): Promise<never> => {
  throw new Error('Server access required');
};
const previewClient: Client = {
  nearby: async () => [],
  cars: async () => [],
  tickets: async () => [],
  saveCar: previewUnavailable,
  open: previewUnavailable,
  close: previewUnavailable,
  pay: previewUnavailable,
  receipt: previewUnavailable,
  erase: previewUnavailable,
  badge: previewUnavailable,
  attachPhoto: previewUnavailable,
  reportMisconduct: previewUnavailable,
  rate: previewUnavailable,
  notifications: async () => [],
};

export function DriverPreview({ language }: Pick<ScreenProps, 'language'>) {
  return <>
    <Text>{language === 'ar' ? 'معاينة محلية لشاشات السائق' : 'Local driver preview. Server actions are unavailable.'}</Text>
    <DriverScreens client={previewClient} language={language} />
  </>;
}

function DriverScreens({ client, language }: { client: Client; language: ScreenProps['language'] }) {
  const label = (english: string, arabic: string) => language === 'ar' ? arabic : english;
  const [page, setPage] = useState<Page>('nearby');
  const [cars, setCars] = useState<Answer<'cars'>>([]);
  const [tickets, setTickets] = useState<Answer<'tickets'>>([]);
  const [sites, setSites] = useState<Answer<'nearby'>>();
  const [nearbyError, setNearbyError] = useState('');
  const [point, setPoint] = useState<{ latitude: number; longitude: number }>();
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [carRef, setCarRef] = useState('');
  const [plate, setPlate] = useState('');
  const [siteId, setSiteId] = useState('');
  const [code, setCode] = useState('');
  const [ticketId, setTicketId] = useState('');
  const [receipt, setReceipt] = useState<Answer<'receipt'>>();
  const [personId, setPersonId] = useState('');
  const [confirmErase, setConfirmErase] = useState(false);
  const [erased, setErased] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [camera, setCamera] = useState(false);
  const scanning = useRef(false);
  const [permission, requestCamera] = useCameraPermissions();

  useEffect(() => {
    if (!point || page !== 'nearby') return;
    let active = true;
    let reading = false;
    const refresh = async () => {
      if (reading) return;
      reading = true;
      try {
        const found = await client.nearby(point.latitude, point.longitude);
        if (active) { setSites(found); setNearbyError(''); }
      } catch (error) {
        if (active) { setSites(undefined); setNearbyError(driverError(error)); }
      } finally {
        reading = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 15_000);
    return () => { active = false; clearInterval(timer); };
  }, [client, page, point]);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(driverError(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function go(next: Page) {
    setPage(next);
    setCamera(false);
    setNotice('');
    setConfirmErase(false);
    if (next === 'cars') void run(async () => setCars(await client.cars()));
    if (next === 'tickets') void run(async () => {
      setTickets(await client.tickets());
      setCars(await client.cars());
    });
  }

  const fields = (name: string, value: string, change: (text: string) => void) => <View>
    <Text>{name}</Text>
    <TextInput accessibilityLabel={name} style={styles.input} autoCorrect={false} value={value} onChangeText={change} editable={!busy} />
  </View>;
  const action = (name: string, work: () => Promise<void>, disabled = false) =>
    <Button label={name} disabled={busy || disabled} onPress={() => void run(work)} />;
  const selected = tickets.find(ticket => ticket.ticketId === ticketId);
  const navigation: { page: Page; title: string }[] = [
    { page: 'nearby', title: label('Nearby parking', 'مواقف قريبة') },
    { page: 'cars', title: label('Saved cars', 'السيارات المحفوظة') },
    { page: 'tickets', title: label('Tickets', 'التذاكر') },
    { page: 'badge', title: label('Check a badge', 'تحقق من شارة') },
    { page: 'alerts', title: label('Alerts', 'التنبيهات') },
    { page: 'privacy', title: label('Privacy', 'الخصوصية') },
  ];

  if (erased) return <Text>{label('Erasure complete. Sign out to end this session.', 'تم الحذف. سجل الخروج لإنهاء الجلسة.')}</Text>;
  return <>
    {navigation.filter(item => item.page !== page).map(item =>
      <Button key={item.page} label={item.title} disabled={busy} onPress={() => go(item.page)} />)}
    <Text accessibilityRole="header" style={styles.heading}>{navigation.find(item => item.page === page)?.title}</Text>
    {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
    {page === 'nearby' && <>
      {action(label('Use my location', 'استخدم موقعي'), async () => {
        const permission = await requestForegroundPermissionsAsync();
        if (!permission.granted) {
          setNotice(label('Location permission denied. Enter coordinates below.', 'تم رفض إذن الموقع. أدخل الإحداثيات أدناه.'));
          return;
        }
        const { coords } = await getCurrentPositionAsync();
        setSites(undefined);
        setPoint({ latitude: coords.latitude, longitude: coords.longitude });
      })}
      {fields(label('Latitude', 'خط العرض'), latitude, setLatitude)}
      {fields(label('Longitude', 'خط الطول'), longitude, setLongitude)}
      <Button label={label('Find parking', 'ابحث عن موقف')} disabled={busy || !latitude.trim() || !longitude.trim()} onPress={() => {
        const coordinates = { latitude: Number(latitude), longitude: Number(longitude) };
        if (!Number.isFinite(coordinates.latitude) || !Number.isFinite(coordinates.longitude)) {
          setNotice(label('Enter numeric coordinates.', 'أدخل إحداثيات رقمية.'));
          return;
        }
        setSites(undefined);
        setPoint(coordinates);
      }} />
      {nearbyError !== '' && <Text accessibilityLiveRegion="polite">{nearbyError}</Text>}
      {point && sites === undefined && nearbyError === '' && <Text>{label('Waiting for nearby parking data.', 'في انتظار بيانات المواقف القريبة.')}</Text>}
      {sites?.length === 0 && <Text>{label('No sites nearby.', 'لا توجد مواقف قريبة.')}</Text>}
      {point && sites && sites.length > 0 && <NearbyMap point={point} sites={sites} language={language} />}
      {sites?.map((site, index) => <View key={site.siteId} style={{ gap: 8 }}>
        <Text>{index + 1}. {site.label} · {Math.round(site.distanceMeters)} m · {site.open ? label('Open', 'مفتوح') : label('Closed', 'مغلق')}</Text>
        <Text>{({ free: label('Spaces available', 'أماكن متاحة'), few: label('Few spaces', 'أماكن قليلة'), full: label('Full', 'ممتلئ'), unknown: label('Availability unknown', 'التوفر غير معروف') })[site.band]}</Text>
        <Text>{site.firstHourFee === null ? label('Price unavailable', 'السعر غير متاح') : label('First hour', 'الساعة الأولى') + ' · ' + site.firstHourFee + ' EGP'}</Text>
        <Button label={label('Use this site', 'اختر هذا الموقف')} onPress={() => { setSiteId(site.siteId); setTicketId(''); setCode(''); go('tickets'); }} />
      </View>)}
    </>}
    {page === 'cars' && <>
      {cars.map(car => <Text key={car.carRef}>{car.plate}</Text>)}
      {fields(label('Plate (Egyptian in Arabic, or Latin letters and digits)', 'اللوحة (مصرية بالعربية، أو حروف لاتينية وأرقام)'), plate, setPlate)}
      <PlateKeypad language={language} disabled={busy} onKey={text => setPlate(current => current + text)} onBackspace={() => setPlate(current => current.slice(0, -1))} />
      {action(label('Save car', 'احفظ السيارة'), async () => {
        await client.saveCar(plate.trim());
        setPlate('');
        setCars(await client.cars());
      }, !plate.trim())}
    </>}
    {page === 'tickets' && <>
      <Button label={label('Start a new ticket', 'ابدأ تذكرة جديدة')} disabled={busy} onPress={() => { setTicketId(''); setCode(''); setReceipt(undefined); }} />
      {tickets.map(ticket => <Button key={ticket.ticketId} disabled={busy}
        label={ticket.siteId + ' · ' + new Date(ticket.openedAt).toLocaleString(language) + ' · ' + (ticket.state === 'open' ? label('Open', 'مفتوحة') : label('Closed', 'مغلقة'))}
        onPress={() => { setTicketId(ticket.ticketId); setCode(''); setReceipt(undefined); }} />)}
      {(!selected || selected.state === 'open') && <>
        {!selected && <>
          {fields(label('Site reference', 'معرف الموقف'), siteId, setSiteId)}
          {cars.map(car => <Button key={car.carRef} disabled={busy} label={(carRef === car.carRef ? '✓ ' : '') + car.plate} onPress={() => setCarRef(car.carRef)} />)}
          {cars.length === 0 && <Text>{label('Save a car before opening a ticket.', 'احفظ سيارة قبل فتح تذكرة.')}</Text>}
        </>}
        {action(camera ? label('Hide camera', 'أخف الكاميرا') : label('Scan parking code', 'امسح رمز الموقف'), async () => {
          if (camera) { setCamera(false); return; }
          const granted = permission?.granted || (await requestCamera()).granted;
          if (!granted) { setNotice(label('Camera permission denied. Enter the code below.', 'تم رفض إذن الكاميرا. أدخل الرمز أدناه.')); return; }
          scanning.current = true;
          setCamera(true);
        })}
        {camera && <CameraView style={{ height: 240 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => {
          if (!scanning.current) return;
          scanning.current = false;
          setCamera(false);
          setCode(data);
          const site = siteFromCode(data);
          if (!selected && site) setSiteId(site);
        }} />}
        {fields(selected ? label('Exit code', 'رمز الخروج') : label('Entry code', 'رمز الدخول'), code, value => {
          setCode(value);
          const site = siteFromCode(value);
          if (!selected && site) setSiteId(site);
        })}
        {action(selected ? label('Close ticket', 'أغلق التذكرة') : label('Open ticket', 'افتح التذكرة'), async () => {
          const updated = selected ? await client.close(selected.ticketId, code.trim()) : await client.open(siteId.trim(), carRef, code.trim());
          setCode('');
          setTicketId(updated.ticketId);
          setTickets(previous => [...previous.filter(ticket => ticket.ticketId !== updated.ticketId), { ...updated, fee: updated.fee }]);
          setTickets(await client.tickets());
        }, !code.trim() || (!selected && (!siteId.trim() || !carRef)))}
      </>}
      {selected?.state === 'closed' && <>
        <Text>{selected.paymentStatus} · {selected.fee ?? '—'} EGP</Text>
        {selected.paymentStatus === 'unpaid' && action(label('Pay in app', 'ادفع في التطبيق'), async () => {
          const answer = await client.pay(selected.ticketId);
          setNotice(answer.message ?? answer.payment.state);
          setTickets(await client.tickets());
        })}
        {action(label('Show receipt', 'اعرض الإيصال'), async () => setReceipt(await client.receipt(selected.ticketId)))}
        {receipt && <Text>{receipt.plate} · {receipt.fee} EGP{'\n'}{receipt.openedAt} → {receipt.closedAt}</Text>}
        <TicketFeedback key={selected.ticketId} client={client} ticketId={selected.ticketId} paid={selected.paymentStatus === 'paid'} language={language} />
      </>}
    </>}
    {page === 'badge' && <BadgeScan client={client} language={language} />}
    {page === 'alerts' && <Notifications client={client} language={language} />}
    {page === 'privacy' && <>
      <Text>{label('We send your phone number to sign in, your plate to manage parking tickets, and your location when you search for nearby parking. You can request erasure of your personal data.', 'نرسل رقم هاتفك لتسجيل الدخول ولوحة سيارتك لإدارة التذاكر وموقعك عند البحث عن موقف قريب. يمكنك طلب حذف بياناتك الشخصية.')}</Text>
      {fields(label('Your account reference', 'معرف حسابك'), personId, value => { setPersonId(value); setConfirmErase(false); })}
      {confirmErase
        ? action(label('Confirm erasure', 'أكد حذف البيانات'), async () => { await client.erase(personId.trim()); setErased(true); })
        : <Button label={label('Request erasure', 'اطلب حذف البيانات')} disabled={!personId.trim() || busy} onPress={() => setConfirmErase(true)} />}
    </>}
  </>;
}
