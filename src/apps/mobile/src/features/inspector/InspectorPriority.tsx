import { randomUUID } from 'expo-crypto';
import { useMemo, useState } from 'react';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import { createInspectorClient, inspectorError, type PriorityFlag } from '@5osh-hatgebak/shared-client/inspector/inspector-client';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Badge, Button, Empty, Field, labeller, List, moment, Notice, Page, Panel, Row, shortRef, useRun, type IconName } from '../../ui';

/** The inspector's client, made once per session for the screen that uses it. */
export function useInspectorClient(token: string) {
  const address = serverAddress();
  return useMemo(() => (address ? createInspectorClient(fetchHandle(address), token, randomUUID) : undefined), [address, token]);
}

/**
 * Inspector mode, the priority list (task D7, Zeyad's slice of the team work plan): every flag the server raised for
 * the inspector's zone (an attendant away from the site, a scan far from the site, a licence about to expire), newest
 * first. Without a connection a request is refused with a clear message and nothing is kept on the phone (ADR-09).
 */
export function InspectorPriority({ token, language }: ScreenProps) {
  const client = useInspectorClient(token);
  const label = labeller(language);
  const { busy, notice, run } = useRun(inspectorError);
  const [zoneId, setZoneId] = useState('');
  const [flags, setFlags] = useState<readonly PriorityFlag[]>();

  if (!client) return <Page><Empty icon="lan-disconnect" title="Server address required." /></Page>;
  const describe = (flag: PriorityFlag): { icon: IconName; title: string; detail: string } => {
    switch (flag.kind) {
      case 'off site':
        return { icon: 'map-marker-off-outline', title: label('Attendant away from the site', 'سايس بعيد عن الموقف'), detail: `${label('Attendant', 'السايس')} ${shortRef(flag.attendantId ?? '')}  ·  ${label('Site', 'الموقف')} ${shortRef(flag.siteId ?? '')}` };
      case 'far-away scan':
        return { icon: 'map-marker-distance', title: label('Scan far from the site', 'مسح بعيد عن الموقف'), detail: `${flag.distanceMeters} ${label('m', 'م')}  ·  ${label('Site', 'الموقف')} ${shortRef(flag.siteId ?? '')}  ·  ${label('ticket', 'تذكرة')} ${shortRef(flag.ticketId ?? '')}` };
      case 'licence expiring':
        return { icon: 'card-account-details-outline', title: label('Licence expiring', 'رخصة على وشك الانتهاء'), detail: `${label('Attendant', 'السايس')} ${shortRef(flag.attendantId ?? '')}  ·  ${label('expires', 'تنتهي')} ${moment(flag.expiresAt ?? '', language, 'date')}` };
    }
  };
  const load = () => run(async () => setFlags(await client.priorityList(zoneId.trim())));

  return (
    <Page onRefresh={zoneId.trim() ? () => void load() : undefined}>
      <Panel>
        <Field label={label('Zone reference', 'معرف المنطقة الفرعية')} value={zoneId} onChangeText={setZoneId} editable={!busy} />
        <Button icon="alert-circle-outline" busy={busy} disabled={!zoneId.trim()} label={label('Show the flags', 'اعرض الإشارات')} onPress={() => void load()} />
      </Panel>
      <Notice notice={notice} />
      {flags?.length === 0 && <Empty icon="check-circle-outline" title={label('Nothing flagged in this zone.', 'لا توجد إشارات في هذه المنطقة.')} />}
      {flags && flags.length > 0 && (
        <List>
          {flags.map((flag, index) => {
            const shown = describe(flag);
            return (
              <Row key={`${flag.kind}-${flag.ticketId ?? flag.licenceId ?? flag.attendantId ?? index}`} leading={<Badge icon={shown.icon} tone={flag.kind === 'licence expiring' ? 'warning' : 'danger'} />}
                title={shown.title} subtitle={`${moment(flag.raisedAt, language)}\n${shown.detail}`} />
            );
          })}
        </List>
      )}
    </Page>
  );
}
