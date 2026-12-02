import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { committeeError } from '@5osh-hatgebak/shared-client/committee/committee-client';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  createSitesClient,
  localDateTimeFromText,
  outlineFromText,
  type CommitteeZone,
  type SitesClient,
  type SpecialEventKind,
} from '@5osh-hatgebak/shared-client/committee/sites-client';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Badge, Button, Choices, Empty, Field, labeller, List, Loading, Notice, Page, Panel, Row, Section, Sheet, shortRef, space, Text, useRun } from '../../ui';
import { wholeNumber } from './screen-kit';

/**
 * The committee's site screen (Karim's slice of the team work plan, screen 9): zones with their sites, and the forms to
 * create a district (the Chair), a zone or a site, change a site's capacity with a reason, and declare a closure or a
 * free period in Cairo time. The server decides who may and what is valid (Rule A); the screen shows its answer.
 */
export function CommitteeHome({ token, language, focused }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createSitesClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <SitesScreen client={client} language={language} focused={focused} /> : <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
}

type Open = 'district' | 'zone' | 'site' | { siteId: string; label: string };

function SitesScreen({ client, language, focused }: { client: SitesClient; language: ScreenProps['language']; focused: boolean }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(committeeError);
  const [zones, setZones] = useState<readonly CommitteeZone[]>();
  const [open, setOpen] = useState<Open>();
  const [districtLabel, setDistrictLabel] = useState('');
  const [zoneDistrict, setZoneDistrict] = useState('');
  const [zoneLabel, setZoneLabel] = useState('');
  const [siteZone, setSiteZone] = useState('');
  const [siteLabel, setSiteLabel] = useState('');
  const [siteOutline, setSiteOutline] = useState('');
  const [siteCapacity, setSiteCapacity] = useState('');
  const [siteHours, setSiteHours] = useState('');
  const [hours, setHours] = useState('');
  const [capacity, setCapacity] = useState('');
  const [capacityReason, setCapacityReason] = useState('');
  const [eventKind, setEventKind] = useState<SpecialEventKind>('closure');
  const [eventFrom, setEventFrom] = useState('');
  const [eventUntil, setEventUntil] = useState('');
  const [eventReason, setEventReason] = useState('');

  const refresh = async () => setZones(await client.zones());
  useEffect(() => {
    if (focused && zones === undefined) void run(refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when the screen first comes into view
  }, [focused]);

  const districts = [...new Set(zones?.map(zone => zone.districtId) ?? [])];
  const refused = (text: string) => setNotice({ tone: 'error', text });
  const close = () => { setOpen(undefined); setNotice(undefined); };
  const site = typeof open === 'object' ? open : undefined;
  const ALL_DAY = 'daily 00:00-24:00';
  const hoursHint = label('For example "daily 08:00-23:00" or "sun-thu 08:00-22:00; fri 13:00-23:00". A site with no opening hours never opens.', 'مثال: "daily 08:00-23:00" أو "sun-thu 08:00-22:00; fri 13:00-23:00". الموقف بلا مواعيد لا يفتح أبدًا.');
  const allDay = (set: (text: string) => void) => (
    <Button kind="quiet" compact icon="time-outline" label={label('All day, every day', 'طوال اليوم، كل يوم')} onPress={() => set(ALL_DAY)} style={{ alignSelf: 'flex-start' }} />
  );

  return (
    <Page onRefresh={() => void run(refresh)}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button compact icon="add" label={label('New site', 'موقف جديد')} onPress={() => { setNotice(undefined); setOpen('site'); }} />
        <Button compact kind="secondary" icon="add" label={label('New zone', 'نطاق جديد')} onPress={() => { setNotice(undefined); setOpen('zone'); }} />
        <Button compact kind="secondary" icon="add" label={label('New district', 'منطقة جديدة')} onPress={() => { setNotice(undefined); setOpen('district'); }} />
      </View>
      <Notice notice={open ? undefined : notice} onDismiss={() => setNotice(undefined)} />
      {zones === undefined && busy && <Loading />}
      {zones?.length === 0 && <Empty icon="map-outline" title={label('No sites to show.', 'لا توجد مواقف لعرضها.')} body={label('Create a zone, then a site in it.', 'أنشئ نطاقًا ثم موقفًا فيه.')} />}
      {zones?.map(zone => (
        <Section key={zone.zoneId} title={`${label('Zone', 'النطاق')} ${shortRef(zone.zoneId)}`} hint={`${label('District', 'المنطقة')} ${shortRef(zone.districtId)}`}>
          {zone.sites.length === 0 ? (
            <Text tone="muted">{label('No sites in this zone yet.', 'لا توجد مواقف في هذا النطاق بعد.')}</Text>
          ) : (
            <List>
              {zone.sites.map(each => (
                <Row key={each.siteId} leading={<Badge icon="parking" tone="accent" size={36} />} title={each.label} subtitle={shortRef(each.siteId)}
                  onPress={() => { setNotice(undefined); setOpen({ siteId: each.siteId, label: each.label }); }} />
              ))}
            </List>
          )}
        </Section>
      ))}

      <Sheet visible={open === 'district'} title={label('New district', 'منطقة جديدة')} onClose={close}>
        <Text tone="muted">{label('Only the Chair creates a district.', 'الرئيس وحده ينشئ المنطقة.')}</Text>
        <Field label={label('Name', 'الاسم')} value={districtLabel} onChangeText={setDistrictLabel} editable={!busy} autoCapitalize="sentences" />
        <Notice notice={notice} />
        <Button busy={busy} label={label('Create the district', 'أنشئ المنطقة')} onPress={() => void run(async () => {
          const districtId = await client.createDistrict(districtLabel.trim());
          setDistrictLabel('');
          setZoneDistrict(districtId);
          setOpen(undefined);
          return `${label('District created', 'أُنشئت المنطقة')}: ${districtId}`;
        })} />
      </Sheet>

      <Sheet visible={open === 'zone'} title={label('New zone', 'نطاق جديد')} onClose={close}>
        {districts.length > 0 && <Choices disabled={busy} value={zoneDistrict} onChange={setZoneDistrict} options={districts.map(id => ({ value: id, label: `${label('District', 'المنطقة')} ${shortRef(id)}` }))} />}
        <Field label={label('District id', 'رقم المنطقة')} value={zoneDistrict} onChangeText={setZoneDistrict} editable={!busy} />
        <Field label={label('Name', 'الاسم')} value={zoneLabel} onChangeText={setZoneLabel} editable={!busy} autoCapitalize="sentences" />
        <Notice notice={notice} />
        <Button busy={busy} label={label('Create the zone', 'أنشئ النطاق')} onPress={() => void run(async () => {
          const zoneId = await client.createZone(zoneDistrict.trim(), zoneLabel.trim());
          setZoneLabel('');
          setSiteZone(zoneId);
          setOpen(undefined);
          await refresh();
          return `${label('Zone created', 'أُنشئ النطاق')}: ${zoneId}`;
        })} />
      </Sheet>

      <Sheet visible={open === 'site'} title={label('New site', 'موقف جديد')} onClose={close}>
        {(zones?.length ?? 0) > 0 && <Choices disabled={busy} value={siteZone} onChange={setSiteZone} options={(zones ?? []).map(zone => ({ value: zone.zoneId, label: `${label('Zone', 'النطاق')} ${shortRef(zone.zoneId)}` }))} />}
        <Field label={label('Zone id', 'رقم النطاق')} value={siteZone} onChangeText={setSiteZone} editable={!busy} />
        <Field label={label('Street name', 'اسم الشارع')} value={siteLabel} onChangeText={setSiteLabel} editable={!busy} autoCapitalize="sentences" />
        <Field multiline label={label('Outline', 'الحدود')} value={siteOutline} onChangeText={setSiteOutline} editable={!busy}
          hint={label('latitude,longitude; latitude,longitude; … three corners or more', 'خط العرض,خط الطول; خط العرض,خط الطول; … ثلاث نقاط أو أكثر')} />
        <Field label={label('Spaces', 'عدد الأماكن')} keyboardType="number-pad" value={siteCapacity} onChangeText={setSiteCapacity} editable={!busy} />
        <Field label={label('Opening hours', 'مواعيد العمل')} value={siteHours} onChangeText={setSiteHours} editable={!busy} hint={hoursHint} />
        {allDay(setSiteHours)}
        <Notice notice={notice} />
        <Button busy={busy} label={label('Create the site', 'أنشئ الموقف')} onPress={() => void run(async () => {
          const outline = outlineFromText(siteOutline);
          const spaces = wholeNumber(siteCapacity);
          if (outline === undefined || spaces === undefined) {
            return refused(label('Type the outline as latitude,longitude pairs and the spaces as a whole number.', 'اكتب الحدود كأزواج خط العرض,خط الطول وعدد الأماكن كرقم صحيح.'));
          }
          const siteId = await client.createSite(siteZone.trim(), siteLabel.trim(), outline, spaces);
          if (siteHours.trim() !== '') await client.setOpeningHours(siteId, siteHours.trim());
          setSiteLabel('');
          setSiteOutline('');
          setSiteCapacity('');
          setSiteHours('');
          setOpen(undefined);
          await refresh();
          return `${label('Site created', 'أُنشئ الموقف')}: ${siteId}`;
        })} />
      </Sheet>

      <Sheet visible={site !== undefined} title={site?.label ?? ''} onClose={close}>
        {site && (
          <>
            <Text variant="caption" tone="faint">{site.siteId}</Text>
            <Notice notice={notice} />
            <Section title={label('Opening hours', 'مواعيد العمل')}>
              <Panel>
                <Field label={label('Weekly hours', 'المواعيد الأسبوعية')} value={hours} onChangeText={setHours} editable={!busy} hint={hoursHint} />
                {allDay(setHours)}
                <Button kind="secondary" icon="time-outline" disabled={busy || !hours.trim()} label={label('Set the hours', 'اضبط المواعيد')} onPress={() => void run(async () => {
                  await client.setOpeningHours(site.siteId, hours.trim());
                  return label('Opening hours set.', 'تم ضبط المواعيد.');
                })} />
              </Panel>
            </Section>
            <Section title={label('Change the number of spaces', 'تغيير عدد الأماكن')}>
              <Panel>
                <Field label={label('New number of spaces', 'العدد الجديد')} keyboardType="number-pad" value={capacity} onChangeText={setCapacity} editable={!busy} />
                <Field label={label('Reason', 'السبب')} value={capacityReason} onChangeText={setCapacityReason} editable={!busy} autoCapitalize="sentences" />
                <Button kind="secondary" disabled={busy} label={label('Change the spaces', 'غيّر عدد الأماكن')} onPress={() => void run(async () => {
                  const spaces = wholeNumber(capacity);
                  if (spaces === undefined) return refused(label('Type the spaces as a whole number.', 'اكتب عدد الأماكن كرقم صحيح.'));
                  const now = await client.changeCapacity(site.siteId, spaces, capacityReason);
                  setCapacityReason('');
                  return `${label('The site now has', 'عدد الأماكن الآن')} ${now} ${label('spaces', 'مكانًا')}`;
                })} />
              </Panel>
            </Section>
            <Section title={label('Closure or free period', 'إغلاق أو فترة مجانية')}>
              <Panel>
                <Choices disabled={busy} value={eventKind} onChange={setEventKind} options={[
                  { value: 'closure', label: label('Closure', 'إغلاق'), icon: 'ban-outline' },
                  { value: 'free period', label: label('Free period', 'فترة مجانية'), icon: 'gift-outline' },
                ]} />
                <Field label={label('From', 'من')} value={eventFrom} onChangeText={setEventFrom} editable={!busy} keyboardType="numbers-and-punctuation" hint={label('YYYY-MM-DD HH:MM, Cairo time', 'YYYY-MM-DD HH:MM بتوقيت القاهرة')} />
                <Field label={label('Until', 'حتى')} value={eventUntil} onChangeText={setEventUntil} editable={!busy} keyboardType="numbers-and-punctuation" hint={label('YYYY-MM-DD HH:MM, Cairo time', 'YYYY-MM-DD HH:MM بتوقيت القاهرة')} />
                <Field label={label('Reason', 'السبب')} value={eventReason} onChangeText={setEventReason} editable={!busy} autoCapitalize="sentences" />
                <Button kind="secondary" disabled={busy} label={label('Declare it', 'أعلن')} onPress={() => void run(async () => {
                  const from = localDateTimeFromText(eventFrom);
                  const until = localDateTimeFromText(eventUntil);
                  if (from === undefined || until === undefined) return refused(label('Type both times as YYYY-MM-DD HH:MM.', 'اكتب الوقتين بالشكل YYYY-MM-DD HH:MM.'));
                  await client.declareSpecialEvent(site.siteId, eventKind, from, until, eventReason);
                  setEventReason('');
                  return label('Declared.', 'تم الإعلان.');
                })} />
              </Panel>
            </Section>
          </>
        )}
      </Sheet>
    </Page>
  );
}
