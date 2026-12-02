import { useState } from 'react';
import { View } from 'react-native';
import { inspectorError } from '@5osh-hatgebak/shared-client/inspector/inspector-client';
import type { ScreenProps } from '../../registry';
import { Button, Empty, Field, labeller, Notice, Page, Panel, Plate, space, Text, useRun } from '../../ui';
import { useInspectorClient } from './InspectorPriority';

/**
 * The plate look-up (task D7, Zeyad's slice of the team work plan): the server's logged join, so one tap leaves one
 * audit entry naming the inspector (Rule F).
 */
export function PlateLookUp({ token, language }: ScreenProps) {
  const client = useInspectorClient(token);
  const label = labeller(language);
  const { busy, notice, run } = useRun(inspectorError);
  const [carRef, setCarRef] = useState('');
  const [siteId, setSiteId] = useState('');
  const [plate, setPlate] = useState('');

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  return (
    <Page>
      <Panel>
        <Field label={label('Car reference', 'معرف السيارة')} value={carRef} editable={!busy} onChangeText={text => { setCarRef(text); setPlate(''); }} />
        <Field label={label('Site reference', 'معرف الموقف')} value={siteId} editable={!busy} onChangeText={text => { setSiteId(text); setPlate(''); }} />
        <Text variant="caption" tone="faint">{label('Every look-up is recorded in the audit log with your name.', 'كل بحث يُسجَّل في سجل المراجعة باسمك.')}</Text>
        <Button icon="search-outline" busy={busy} disabled={!carRef.trim() || !siteId.trim()} label={label('Look up the plate', 'ابحث عن اللوحة')} onPress={() => void run(async () => setPlate(await client.lookUpPlate(carRef.trim(), siteId.trim())))} />
      </Panel>
      <Notice notice={notice} />
      {plate !== '' && (
        <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
          <Plate plate={plate} size="large" />
          <Text tone="muted">{plate}</Text>
        </View>
      )}
    </Page>
  );
}
