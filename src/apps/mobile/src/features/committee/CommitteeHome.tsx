import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  createSitesClient,
  localDateTimeFromText,
  outlineFromText,
  type CommitteeZone,
  type SitesClient,
  type SpecialEventKind,
} from '@5osh-hatgebak/shared-client/committee/sites-client';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Field, labeller, Notice, Section, useActions, wholeNumber } from './screen-kit';

/**
 * The committee's site screen (Karim's slice of the team work plan, screen 9): zones with their sites, and the forms to
 * create a district (the Chair), a zone or a site, change a site's capacity with a reason, and declare a closure or a
 * free period in Cairo time. The server decides who may and what is valid (Rule A); the screen shows its answer.
 */
export function CommitteeHome({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createSitesClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <SitesScreen client={client} language={language} /> : <Text>Server address required.</Text>;
}

function SitesScreen({ client, language }: { client: SitesClient; language: ScreenProps['language'] }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useActions();
  const [zones, setZones] = useState<readonly CommitteeZone[]>();
  const [districtLabel, setDistrictLabel] = useState('');
  const [zoneDistrict, setZoneDistrict] = useState('');
  const [zoneLabel, setZoneLabel] = useState('');
  const [siteZone, setSiteZone] = useState('');
  const [siteLabel, setSiteLabel] = useState('');
  const [siteOutline, setSiteOutline] = useState('');
  const [siteCapacity, setSiteCapacity] = useState('');
  const [capacitySite, setCapacitySite] = useState('');
  const [capacity, setCapacity] = useState('');
  const [capacityReason, setCapacityReason] = useState('');
  const [eventSite, setEventSite] = useState('');
  const [eventKind, setEventKind] = useState<SpecialEventKind>('closure');
  const [eventFrom, setEventFrom] = useState('');
  const [eventUntil, setEventUntil] = useState('');
  const [eventReason, setEventReason] = useState('');

  const field = (name: string, value: string, change: (text: string) => void) => <Field name={name} value={value} onChange={change} editable={!busy} />;
  const action = (name: string, work: () => Promise<string | void>) => <Button label={name} disabled={busy} onPress={() => void run(work)} />;
  const refresh = async () => setZones(await client.zones());

  return (
    <>
      <Notice text={notice} />

      <Section title={label('Sites by zone', 'المواقف حسب النطاق')} />
      {action(label('Show my sites', 'اعرض المواقف'), refresh)}
      {zones?.length === 0 && <Text>{label('No sites to show.', 'لا توجد مواقف لعرضها.')}</Text>}
      {zones?.map((zone) => (
        <View key={zone.zoneId} style={{ gap: 4 }}>
          <Text style={{ fontWeight: '600' }}>{label('Zone', 'النطاق')} {zone.zoneId} · {label('District', 'المنطقة')} {zone.districtId}</Text>
          {zone.sites.map((site) => (
            <Text key={site.siteId}>• {site.label} ({site.siteId})</Text>
          ))}
        </View>
      ))}

      <Section title={label('New district (the Chair)', 'منطقة جديدة (الرئيس)')} />
      {field(label('Name', 'الاسم'), districtLabel, setDistrictLabel)}
      {action(label('Create the district', 'أنشئ المنطقة'), async () => {
        const districtId = await client.createDistrict(districtLabel.trim());
        setDistrictLabel('');
        return `${label('District created', 'أُنشئت المنطقة')}: ${districtId}`;
      })}

      <Section title={label('New zone', 'نطاق جديد')} />
      {field(label('District id', 'رقم المنطقة'), zoneDistrict, setZoneDistrict)}
      {field(label('Name', 'الاسم'), zoneLabel, setZoneLabel)}
      {action(label('Create the zone', 'أنشئ النطاق'), async () => {
        const zoneId = await client.createZone(zoneDistrict.trim(), zoneLabel.trim());
        setZoneLabel('');
        await refresh();
        return `${label('Zone created', 'أُنشئ النطاق')}: ${zoneId}`;
      })}

      <Section title={label('New site', 'موقف جديد')} />
      {field(label('Zone id', 'رقم النطاق'), siteZone, setSiteZone)}
      {field(label('Street name', 'اسم الشارع'), siteLabel, setSiteLabel)}
      {field(label('Outline: latitude,longitude; … (three corners or more)', 'الحدود: خط العرض,خط الطول; … (ثلاث نقاط أو أكثر)'), siteOutline, setSiteOutline)}
      {field(label('Spaces', 'عدد الأماكن'), siteCapacity, setSiteCapacity)}
      {action(label('Create the site', 'أنشئ الموقف'), async () => {
        const outline = outlineFromText(siteOutline);
        const spaces = wholeNumber(siteCapacity);
        if (outline === undefined || spaces === undefined) {
          return label('Type the outline as latitude,longitude pairs and the spaces as a whole number.', 'اكتب الحدود كأزواج خط العرض,خط الطول وعدد الأماكن كرقم صحيح.');
        }
        const siteId = await client.createSite(siteZone.trim(), siteLabel.trim(), outline, spaces);
        setSiteLabel('');
        setSiteOutline('');
        setSiteCapacity('');
        await refresh();
        return `${label('Site created', 'أُنشئ الموقف')}: ${siteId}`;
      })}

      <Section title={label('Change the number of spaces', 'تغيير عدد الأماكن')} />
      {field(label('Site id', 'رقم الموقف'), capacitySite, setCapacitySite)}
      {field(label('New number of spaces', 'العدد الجديد'), capacity, setCapacity)}
      {field(label('Reason', 'السبب'), capacityReason, setCapacityReason)}
      {action(label('Change the spaces', 'غيّر عدد الأماكن'), async () => {
        const spaces = wholeNumber(capacity);
        if (spaces === undefined) {
          return label('Type the spaces as a whole number.', 'اكتب عدد الأماكن كرقم صحيح.');
        }
        const now = await client.changeCapacity(capacitySite.trim(), spaces, capacityReason);
        setCapacityReason('');
        return `${label('The site now has', 'عدد الأماكن الآن')} ${now} ${label('spaces', 'مكانًا')}`;
      })}

      <Section title={label('Closure or free period', 'إغلاق أو فترة مجانية')} />
      {field(label('Site id', 'رقم الموقف'), eventSite, setEventSite)}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['closure', 'free period'] as const).map((kind) => (
          <Button
            key={kind}
            label={`${eventKind === kind ? '✓ ' : ''}${kind === 'closure' ? label('Closure', 'إغلاق') : label('Free period', 'فترة مجانية')}`}
            disabled={busy}
            onPress={() => setEventKind(kind)}
          />
        ))}
      </View>
      {field(label('From (YYYY-MM-DD HH:MM, Cairo time)', 'من (YYYY-MM-DD HH:MM بتوقيت القاهرة)'), eventFrom, setEventFrom)}
      {field(label('Until (YYYY-MM-DD HH:MM, Cairo time)', 'حتى (YYYY-MM-DD HH:MM بتوقيت القاهرة)'), eventUntil, setEventUntil)}
      {field(label('Reason', 'السبب'), eventReason, setEventReason)}
      {action(label('Declare it', 'أعلن'), async () => {
        const from = localDateTimeFromText(eventFrom);
        const until = localDateTimeFromText(eventUntil);
        if (from === undefined || until === undefined) {
          return label('Type both times as YYYY-MM-DD HH:MM.', 'اكتب الوقتين بالشكل YYYY-MM-DD HH:MM.');
        }
        await client.declareSpecialEvent(eventSite.trim(), eventKind, from, until, eventReason);
        setEventReason('');
        return label('Declared.', 'تم الإعلان.');
      })}
      {notice !== '' && <Button label={label('Clear the message', 'امسح الرسالة')} disabled={busy} onPress={() => setNotice('')} />}
    </>
  );
}
