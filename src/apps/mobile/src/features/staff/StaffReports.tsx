import { useState } from 'react';
import { staffError } from '@5osh-hatgebak/shared-client/staff/staff-client';
import type { ScreenProps } from '../../registry';
import { Button, Choices, Empty, Field, labeller, Notice, Page, Panel, Text, useRun } from '../../ui';
import { staffClient } from './staff-session';

type Kind = 'complaint' | 'inspection' | 'road-block';

/**
 * Staff reports (the team work plan): a complaint about a person, an inspection report for a site, and the confirmation
 * or rejection of a road-block report. The screens collect and display only (Rule A); who may complain about whom, and
 * what happens to a report, is the server's decision. The routes are the contract expected from the messages-and-
 * complaints slice; until its operations land, the server answers 404 and the screen says the action is unavailable.
 */
export function StaffReports({ token, language }: ScreenProps) {
  const client = staffClient(token);
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(staffError);
  const [kind, setKind] = useState<Kind>('complaint');
  const [aboutPersonId, setAboutPersonId] = useState('');
  const [complaint, setComplaint] = useState('');
  const [siteId, setSiteId] = useState('');
  const [findings, setFindings] = useState('');
  const [reportId, setReportId] = useState('');
  const [reason, setReason] = useState('');
  const sent = label('Sent to the server.', 'تم الإرسال إلى الخادم.');

  if (!client) return <Page><Empty icon="lan-disconnect" title="Server address required." /></Page>;
  return (
    <Page>
      <Choices disabled={busy} value={kind} onChange={next => { setKind(next); setNotice(undefined); }} options={[
        { value: 'complaint', label: label('Complaint', 'شكوى'), icon: 'account-alert-outline' },
        { value: 'inspection', label: label('Inspection report', 'تقرير تفتيش'), icon: 'clipboard-text-outline' },
        { value: 'road-block', label: label('Road block', 'إغلاق طريق'), icon: 'road-variant' },
      ]} />
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />

      {kind === 'complaint' && (
        <Panel>
          <Text tone="muted">{label('About a person below you in the hierarchy; the server routes it to the person above you.', 'عن شخص أدنى منك في التسلسل؛ الخادم يوجهها إلى من هو أعلى منك.')}</Text>
          <Field label={label('Reference of the person', 'معرف الشخص')} value={aboutPersonId} onChangeText={setAboutPersonId} editable={!busy} />
          <Field multiline autoCapitalize="sentences" label={label('What happened', 'ماذا حدث')} value={complaint} onChangeText={setComplaint} editable={!busy} />
          <Button icon="send-outline" busy={busy} disabled={!aboutPersonId.trim() || !complaint.trim()} label={label('File complaint', 'قدم الشكوى')} onPress={() => void run(async () => {
            await client.fileComplaint(aboutPersonId.trim(), complaint.trim());
            setComplaint('');
            return sent;
          })} />
        </Panel>
      )}

      {kind === 'inspection' && (
        <Panel>
          <Field label={label('Site reference', 'معرف الموقف')} value={siteId} onChangeText={setSiteId} editable={!busy} />
          <Field multiline autoCapitalize="sentences" label={label('Findings', 'الملاحظات')} value={findings} onChangeText={setFindings} editable={!busy} />
          <Button icon="send-outline" busy={busy} disabled={!siteId.trim() || !findings.trim()} label={label('File inspection report', 'قدم تقرير التفتيش')} onPress={() => void run(async () => {
            await client.fileInspectionReport(siteId.trim(), findings.trim());
            setFindings('');
            return sent;
          })} />
        </Panel>
      )}

      {kind === 'road-block' && (
        <Panel>
          <Field label={label('Road-block report reference', 'معرف بلاغ إغلاق الطريق')} value={reportId} onChangeText={setReportId} editable={!busy} />
          <Button icon="check" busy={busy} disabled={!reportId.trim()} label={label('Confirm the block', 'أكد الإغلاق')} onPress={() => void run(async () => {
            await client.confirmRoadBlock(reportId.trim());
            return sent;
          })} />
          <Field label={label('Reason for rejecting', 'سبب الرفض')} value={reason} onChangeText={setReason} editable={!busy} />
          <Button kind="secondary" icon="close" disabled={busy || !reportId.trim() || !reason.trim()} label={label('Reject the report', 'ارفض البلاغ')} onPress={() => void run(async () => {
            await client.rejectRoadBlock(reportId.trim(), reason.trim());
            setReason('');
            return sent;
          })} />
        </Panel>
      )}
    </Page>
  );
}
