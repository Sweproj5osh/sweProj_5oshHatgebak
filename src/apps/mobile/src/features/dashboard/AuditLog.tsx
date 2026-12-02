import { useState } from 'react';
import { View } from 'react-native';
import { committeeError, type AuditLine } from '@5osh-hatgebak/shared-client/committee/committee-client';
import type { ScreenProps } from '../../registry';
import { Badge, Button, Empty, Field, labeller, List, moment, Notice, Page, Panel, Row, shortRef, space, Text, useRun } from '../../ui';
import { useCommitteeClient } from './DashboardHome';

/**
 * The audit-log view (Zeyad's slice of the team work plan): the entries this person may see, and the server's check
 * that the hash chain is intact. Read only; the log is append-only on the server (ADR-10).
 */
export function AuditLog({ token, language }: ScreenProps) {
  const client = useCommitteeClient(token);
  const label = labeller(language);
  const { busy, notice, run } = useRun(committeeError);
  const [districtId, setDistrictId] = useState('');
  const [entries, setEntries] = useState<readonly AuditLine[]>();
  const [chain, setChain] = useState<boolean>();

  if (!client) return <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
  return (
    <Page>
      <Panel>
        <Field label={label('District', 'المنطقة')} value={districtId} onChangeText={setDistrictId} editable={!busy} hint={label('Blank for everything you may see', 'فارغ لكل ما يمكنك رؤيته')} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button compact icon="reader-outline" disabled={busy} label={label('Show the log', 'اعرض السجل')} onPress={() => void run(async () => setEntries(await client.auditLog(districtId.trim() === '' ? undefined : districtId.trim())))} />
          <Button compact kind="secondary" icon="link-outline" disabled={busy} label={label('Verify the chain', 'تحقق من السلسلة')} onPress={() => void run(async () => setChain(await client.auditChainIntact()))} />
        </View>
      </Panel>
      <Notice notice={notice} />
      {chain !== undefined && (
        <Panel tone={chain ? 'success' : 'danger'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Badge icon={chain ? 'link-outline' : 'unlink-outline'} tone={chain ? 'success' : 'danger'} />
            <Text variant="bodyStrong" tone={chain ? 'success' : 'danger'} style={{ flex: 1 }}>
              {chain ? label('The chain verifies: no entry was altered or cut.', 'السلسلة سليمة: لم يُعدَّل أو يُقطع أي قيد.') : label('The chain does NOT verify.', 'السلسلة غير سليمة.')}
            </Text>
          </View>
        </Panel>
      )}
      {entries?.length === 0 && <Empty icon="reader-outline" title={label('No entries.', 'لا توجد قيود.')} />}
      {entries && entries.length > 0 && (
        <List>
          {entries.map(entry => (
            <Row key={entry.id} leading={<Text variant="label" tone="faint" style={{ minWidth: 40 }}>#{entry.id}</Text>} title={entry.operation}
              subtitle={`${moment(entry.recordedAt, language)}  ·  ${entry.actorKind}${entry.personId === undefined ? '' : ` ${shortRef(entry.personId)}`}${entry.reason === undefined ? '' : `\n${entry.reason}`}`} />
          ))}
        </List>
      )}
    </Page>
  );
}
