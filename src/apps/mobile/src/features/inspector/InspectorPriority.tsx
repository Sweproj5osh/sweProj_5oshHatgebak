import { randomUUID } from 'expo-crypto';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createInspectorClient, inspectorError, type InspectorClient, type PriorityFlag } from '@5osh-hatgebak/shared-client/inspector/inspector-client';
import { useMemo, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';

/**
 * Inspector mode, the priority list and the plate look-up (task D7, Zeyad's slice of the team work plan). The list is
 * every flag the server raised for the inspector's zone (an attendant away from the site, a scan far from the site, a
 * licence about to expire), newest first. The plate look-up is the server's logged join: one tap, one audit entry.
 * Without a connection a request is refused with a clear message and nothing is kept on the phone (ADR-09).
 */
export function InspectorPriority({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createInspectorClient(fetchHandle(address), token, randomUUID) : undefined), [address, token]);
  return client ? <PriorityScreens client={client} language={language} /> : <Text>Server address required.</Text>;
}

function PriorityScreens({ client, language }: { client: InspectorClient; language: ScreenProps['language'] }) {
  const label = (english: string, arabic: string) => (language === 'ar' ? arabic : english);
  const [zoneId, setZoneId] = useState('');
  const [flags, setFlags] = useState<readonly PriorityFlag[]>();
  const [carRef, setCarRef] = useState('');
  const [siteId, setSiteId] = useState('');
  const [plate, setPlate] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(inspectorError(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const action = (name: string, work: () => Promise<void>, disabled = false) => <Button label={name} disabled={busy || disabled} onPress={() => void run(work)} />;
  const field = (name: string, value: string, change: (text: string) => void) => (
    <View>
      <Text>{name}</Text>
      <TextInput accessibilityLabel={name} style={styles.input} autoCorrect={false} value={value} onChangeText={change} editable={!busy} />
    </View>
  );
  const describe = (flag: PriorityFlag): string => {
    switch (flag.kind) {
      case 'off site':
        return `${label('Attendant away from the site', 'سايس بعيد عن الموقف')} · ${flag.attendantId} · ${flag.siteId}`;
      case 'far-away scan':
        return `${label('Scan far from the site', 'مسح بعيد عن الموقف')} · ${flag.distanceMeters} m · ${flag.siteId} · ${label('ticket', 'تذكرة')} ${flag.ticketId}`;
      case 'licence expiring':
        return `${label('Licence expiring', 'رخصة على وشك الانتهاء')} · ${flag.attendantId} · ${label('expires', 'تنتهي')} ${new Date(flag.expiresAt ?? '').toLocaleDateString(language)}${flag.siteId === undefined ? '' : ` · ${flag.siteId}`}`;
    }
  };

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>{label('Priority list', 'قائمة الأولوية')}</Text>
      {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {field(label('Zone reference', 'معرف المنطقة الفرعية'), zoneId, setZoneId)}
      {action(label('Show the flags', 'اعرض الإشارات'), async () => setFlags(await client.priorityList(zoneId.trim())), !zoneId.trim())}
      {flags?.length === 0 && <Text>{label('Nothing flagged in this zone.', 'لا توجد إشارات في هذه المنطقة.')}</Text>}
      {flags?.map((flag, index) => (
        <Text key={`${flag.kind}-${flag.ticketId ?? flag.licenceId ?? flag.attendantId ?? index}`}>
          {index + 1}. {new Date(flag.raisedAt).toLocaleString(language)} · {describe(flag)}
        </Text>
      ))}
      <Text accessibilityRole="header" style={styles.heading}>{label('Plate look-up', 'البحث عن لوحة')}</Text>
      {field(label('Car reference', 'معرف السيارة'), carRef, (text) => { setCarRef(text); setPlate(''); })}
      {field(label('Site reference', 'معرف الموقف'), siteId, (text) => { setSiteId(text); setPlate(''); })}
      {action(label('Look up the plate (logged)', 'ابحث عن اللوحة (يُسجَّل)'), async () => setPlate(await client.lookUpPlate(carRef.trim(), siteId.trim())), !carRef.trim() || !siteId.trim())}
      {plate !== '' && <Text>{label('Plate', 'اللوحة')}: {plate}</Text>}
    </>
  );
}
