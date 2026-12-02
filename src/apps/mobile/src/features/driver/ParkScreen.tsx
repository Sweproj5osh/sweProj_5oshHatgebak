import { getCurrentPositionAsync, requestForegroundPermissionsAsync } from 'expo-location';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { driverError, siteFromCode, type DriverClient } from '@5osh-hatgebak/shared-client/driver/driver-client';
import type { NearbySite } from '@5osh-hatgebak/shared-client/map/driver-map-api';
import type { ScreenProps } from '../../registry';
import { Badge, Button, CameraSheet, Choices, Empty, Field, labeller, List, Loading, money, moment, Notice, Page, Panel, Pill, Plate, Row, Section, Sheet, space, Text, useRun } from '../../ui';
import { AddCar } from './CarsScreen';
import { driverClient, rememberSites, siteName } from './driver-session';
import { EndParking } from './EndParking';
import { NearbyMap, PinNumber } from './NearbyMap';
import { TicketDetail } from './TicketDetail';
import { bandWord } from './words';

type Answer<Method extends keyof DriverClient> = Awaited<ReturnType<DriverClient[Method]>>;

export function ParkScreen({ token, language, focused }: ScreenProps) {
  const client = driverClient(token);
  return client ? <Park client={client} language={language} focused={focused} /> : <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
}

/**
 * Parking, from the street: the stays open now with their way out, starting a stay by scanning the attendant's entry
 * code, and the sites around the driver with their free-space band and first-hour price, re-read every 15 seconds while
 * the screen is on show. Every figure is the server's (Rule A, Rule I).
 */
function Park({ client, language, focused }: { client: DriverClient; language: ScreenProps['language']; focused: boolean }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(driverError);
  const [tickets, setTickets] = useState<Answer<'tickets'>>();
  const [cars, setCars] = useState<Answer<'cars'>>([]);
  const [point, setPoint] = useState<{ latitude: number; longitude: number }>();
  const [sites, setSites] = useState<Answer<'nearby'>>();
  const [nearbyError, setNearbyError] = useState('');
  const [typing, setTyping] = useState(false);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [start, setStart] = useState<{ stage: 'camera' | 'sheet'; siteId: string; code: string }>();
  const [carRef, setCarRef] = useState('');
  const [addingCar, setAddingCar] = useState(false);
  const [ended, setEnded] = useState<string>();

  const reload = async () => {
    setTickets(await client.tickets());
    setCars(await client.cars());
  };

  useEffect(() => {
    if (focused) void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen comes into view
  }, [focused]);

  useEffect(() => {
    if (carRef === '' && cars.length === 1 && cars[0]) setCarRef(cars[0].carRef);
  }, [cars, carRef]);

  useEffect(() => {
    if (!point || !focused) return;
    let active = true;
    let reading = false;
    const refresh = async () => {
      if (reading) return;
      reading = true;
      try {
        const found = await client.nearby(point.latitude, point.longitude);
        if (active) { setSites(found); setNearbyError(''); rememberSites(found); }
      } catch (error) {
        if (active) { setSites(undefined); setNearbyError(driverError(error)); }
      } finally {
        reading = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 15_000);
    return () => { active = false; clearInterval(timer); };
  }, [client, focused, point]);

  const open = tickets?.filter(ticket => ticket.state === 'open') ?? [];
  const endedTicket = tickets?.find(ticket => ticket.ticketId === ended);
  const chosenSite = start && sites?.find(site => site.siteId === start.siteId);
  const withCode = (code: string) => setStart(previous => {
    const site = siteFromCode(code);
    return { stage: 'sheet', code, siteId: site || (previous?.siteId ?? '') };
  });
  const choose = (site: NearbySite) => { setNotice(undefined); setStart({ stage: 'sheet', siteId: site.siteId, code: '' }); };

  return (
    <Page onRefresh={() => void run(reload)}>
      <Notice notice={start ? undefined : notice} onDismiss={() => setNotice(undefined)} />

      {endedTicket && endedTicket.state === 'closed' && (
        <Section title={label('Parking ended', 'انتهى الركن')} action={<Button kind="quiet" compact label={label('Done', 'تم')} onPress={() => setEnded(undefined)} />}>
          <Text tone="muted">{siteName(endedTicket.siteId, language)}</Text>
          <TicketDetail client={client} ticket={endedTicket} onChanged={async () => setTickets(await client.tickets())} />
        </Section>
      )}

      {open.length > 0 && (
        <Section title={label('Parked now', 'متوقفة الآن')}>
          {open.map(ticket => (
            <Panel key={ticket.ticketId} tone="accent">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Badge icon="parking" tone="accent" size={44} />
                <View style={{ flex: 1 }}>
                  <Text variant="heading">{siteName(ticket.siteId, language)}</Text>
                  <Text tone="muted">{label('Since', 'منذ')} {moment(ticket.openedAt, language)}</Text>
                </View>
              </View>
              <EndParking client={client} ticketId={ticket.ticketId} place={siteName(ticket.siteId, language)} onClosed={async closed => {
                setEnded(closed.ticketId);
                setTickets(await client.tickets());
              }} />
            </Panel>
          ))}
        </Section>
      )}

      <Section title={label('Start parking', 'ابدأ الركن')}>
        <Panel>
          <Text tone="muted">{label('Scan the code the attendant shows you. The street and the price come with it.', 'امسح الرمز الذي يعرضه السايس. يأتي معه الشارع والسعر.')}</Text>
          <Button icon="qr-code-outline" label={label('Scan the entry code', 'امسح رمز الدخول')} onPress={() => { setNotice(undefined); setStart({ stage: 'camera', siteId: '', code: '' }); }} />
          <Button kind="quiet" label={label('Type the code instead', 'اكتب الرمز بدلًا من ذلك')} onPress={() => { setNotice(undefined); setStart({ stage: 'sheet', siteId: '', code: '' }); }} />
        </Panel>
      </Section>

      <Section title={label('Parking near you', 'مواقف قريبة منك')}>
        {!point ? (
          <Panel>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Badge icon="location-outline" tone="accent" />
              <Text tone="muted" style={{ flex: 1 }}>{label('See the streets around you, how full they are and the official price.', 'شاهد الشوارع حولك ومدى امتلائها والسعر الرسمي.')}</Text>
            </View>
            <Button kind="secondary" icon="locate-outline" disabled={busy} label={label('Use my location', 'استخدم موقعي')} onPress={() => void run(async () => {
              const permission = await requestForegroundPermissionsAsync();
              if (!permission.granted) {
                setTyping(true);
                setNotice({ tone: 'error', text: label('Location permission denied. Enter coordinates below.', 'تم رفض إذن الموقع. أدخل الإحداثيات أدناه.') });
                return;
              }
              const { coords } = await getCurrentPositionAsync();
              setSites(undefined);
              setPoint({ latitude: coords.latitude, longitude: coords.longitude });
            })} />
            {!typing && <Button kind="quiet" label={label('Enter coordinates instead', 'أدخل الإحداثيات بدلًا من ذلك')} onPress={() => setTyping(true)} />}
          </Panel>
        ) : (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Button kind="quiet" compact icon="locate-outline" label={label('Search somewhere else', 'ابحث في مكان آخر')} onPress={() => { setPoint(undefined); setSites(undefined); setNearbyError(''); }} />
          </View>
        )}
        {typing && !point && (
          <Panel>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}><Field label={label('Latitude', 'خط العرض')} keyboardType="numbers-and-punctuation" value={latitude} onChangeText={setLatitude} editable={!busy} /></View>
              <View style={{ flex: 1 }}><Field label={label('Longitude', 'خط الطول')} keyboardType="numbers-and-punctuation" value={longitude} onChangeText={setLongitude} editable={!busy} /></View>
            </View>
            <Button kind="secondary" icon="search-outline" label={label('Find parking', 'ابحث عن موقف')} disabled={busy || !latitude.trim() || !longitude.trim()} onPress={() => {
              const coordinates = { latitude: Number(latitude), longitude: Number(longitude) };
              if (!Number.isFinite(coordinates.latitude) || !Number.isFinite(coordinates.longitude)) {
                setNotice({ tone: 'error', text: label('Enter numeric coordinates.', 'أدخل إحداثيات رقمية.') });
                return;
              }
              setSites(undefined);
              setPoint(coordinates);
            }} />
          </Panel>
        )}
        {nearbyError !== '' && <Notice notice={{ tone: 'error', text: nearbyError }} />}
        {point && sites === undefined && nearbyError === '' && <Loading />}
        {sites?.length === 0 && <Empty icon="walk-outline" title={label('No sites nearby.', 'لا توجد مواقف قريبة.')} body={label('There is no committee site within 2 km of this point.', 'لا يوجد موقف تابع للجنة في نطاق 2 كم من هذه النقطة.')} />}
        {point && sites && sites.length > 0 && (
          <>
            <NearbyMap point={point} sites={sites} onSelect={choose} />
            <List>
              {sites.map((site, index) => {
                const band = bandWord(site.band, language);
                return (
                  <Row
                    key={site.siteId}
                    leading={<PinNumber number={index + 1} band={site.band} />}
                    title={site.label}
                    subtitle={`${Math.round(site.distanceMeters)} ${label('m', 'م')}  ·  ${site.firstHourFee === null ? label('Price unavailable', 'السعر غير متاح') : `${money(site.firstHourFee, language)} ${label('first hour', 'للساعة الأولى')}`}`}
                    trailing={<Pill label={site.open ? band.text : label('Closed', 'مغلق')} tone={site.open ? band.tone : 'neutral'} />}
                    onPress={() => choose(site)}
                  />
                );
              })}
            </List>
          </>
        )}
      </Section>

      <CameraSheet visible={start?.stage === 'camera'} title={label('Scan the entry code', 'امسح رمز الدخول')} capture={{ kind: 'code', onCode: withCode }}
        onClose={() => setStart(previous => previous && { ...previous, stage: 'sheet' })} />
      <Sheet visible={start?.stage === 'sheet'} title={label('Start parking', 'ابدأ الركن')} onClose={() => setStart(undefined)}>
        {start && (
          <>
            <Panel>
              <Text variant="caption" tone="muted">{label('Street', 'الشارع')}</Text>
              <Text variant="heading">{start.siteId ? (chosenSite?.label ?? siteName(start.siteId, language)) : label('Comes with the entry code', 'يأتي مع رمز الدخول')}</Text>
              {chosenSite && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Pill label={bandWord(chosenSite.band, language).text} tone={bandWord(chosenSite.band, language).tone} />
                  {chosenSite.firstHourFee !== null && <Pill tone="accent" label={`${money(chosenSite.firstHourFee, language)} ${label('first hour', 'للساعة الأولى')}`} />}
                </View>
              )}
            </Panel>
            <Section title={label('Your car', 'سيارتك')}>
              {cars.length === 0 ? (
                <Panel>
                  <Text tone="muted">{label('Save a car before opening a ticket.', 'احفظ سيارة قبل فتح تذكرة.')}</Text>
                  <Button kind="secondary" icon="add" label={label('Add a car', 'أضف سيارة')} onPress={() => { setStart(undefined); setAddingCar(true); }} />
                </Panel>
              ) : (
                <List>
                  {cars.map(car => <Row key={car.carRef} title={<Plate plate={car.plate} />} selected={carRef === car.carRef} disabled={busy}
                    trailing={carRef === car.carRef ? <Pill tone="accent" icon="checkmark" label={label('This car', 'هذه السيارة')} /> : undefined} onPress={() => setCarRef(car.carRef)} />)}
                </List>
              )}
            </Section>
            <Section title={label('Entry code', 'رمز الدخول')}>
              <Field label={label('Code', 'الرمز')} value={start.code} editable={!busy} onChangeText={code => setStart({ ...start, code, siteId: siteFromCode(code) || start.siteId })}
                hint={start.code.trim() ? label('Code ready.', 'الرمز جاهز.') : label('Scan it, or paste the code text here.', 'امسحه، أو الصق نص الرمز هنا.')} />
              <Button kind="secondary" icon="qr-code-outline" disabled={busy} label={start.code ? label('Scan again', 'امسح مرة أخرى') : label('Scan the entry code', 'امسح رمز الدخول')} onPress={() => setStart({ ...start, stage: 'camera' })} />
              {!chosenSite && sites && sites.length > 0 && (
                <Choices disabled={busy} value={start.siteId} onChange={siteId => setStart({ ...start, siteId })} options={sites.map(site => ({ value: site.siteId, label: site.label }))} />
              )}
              {!chosenSite && <Field label={label('Site reference', 'معرف الموقف')} value={start.siteId} editable={!busy} onChangeText={siteId => setStart({ ...start, siteId })}
                hint={label('Filled in from the code.', 'يُملأ من الرمز.')} />}
            </Section>
            <Notice notice={notice} />
            <Button icon="parking" busy={busy} disabled={!start.code.trim() || !start.siteId.trim() || !carRef} label={label('Open the ticket', 'افتح التذكرة')} onPress={() => void run(async () => {
              const updated = await client.open(start.siteId.trim(), carRef, start.code.trim());
              setTickets(previous => [...(previous ?? []).filter(ticket => ticket.ticketId !== updated.ticketId), { ...updated, fee: updated.fee }]);
              setStart(undefined);
              setTickets(await client.tickets());
              return label(`Ticket open at ${siteName(updated.siteId, language)}.`, `تم فتح التذكرة في ${siteName(updated.siteId, language)}.`);
            })} />
          </>
        )}
      </Sheet>
      <AddCar client={client} visible={addingCar} onClose={() => setAddingCar(false)} onSaved={async () => setCars(await client.cars())} />
    </Page>
  );
}
