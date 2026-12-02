import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { committeeError } from '@5osh-hatgebak/shared-client/committee/committee-client';
import { fetchHandle } from '@5osh-hatgebak/shared-client/fetch-handle';
import {
  createReportsClient,
  type AttendantRating,
  type ComplaintLine,
  type ComplaintView,
  type MismatchLine,
  type PlaceQuery,
  type RankedSiteLine,
  type RefusedScansAtSite,
  type ReportsClient,
  type RoadBlockLine,
  type SiteNoteLine,
} from '@5osh-hatgebak/shared-client/committee/reports-client';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Button, Choices, Empty, Field, labeller, List, Loading, moment, Notice, Page, Panel, Pill, Row, Section, shortRef, space, Stat, Text, useRun, type PillTone } from '../../ui';
import { roadBlockWord } from '../staff/staff-session';

/**
 * The committee's complaints and reports screen (Marcelino's slice of the team work plan, ADR-32): the complaints inbox
 * with assignment, escalation and decision; road blocks, inspection and mismatch reports of a place; the refused scans
 * of a day (SR9); the sites ranked by visits in a month (SR11); and an attendant's rating. The server decides who may
 * and what is valid (Rule A); the screen shows its answer.
 */
export function ComplaintsAndReports({ token, language, focused }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createReportsClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <ReportsScreen client={client} language={language} focused={focused} /> : <Page><Empty icon="cloud-offline-outline" title="Server address required." /></Page>;
}

type Part = 'complaints' | 'place' | 'ranking' | 'rating';

function ReportsScreen({ client, language, focused }: { client: ReportsClient; language: ScreenProps['language']; focused: boolean }) {
  const label = labeller(language);
  const { busy, notice, setNotice, run } = useRun(committeeError);
  const [part, setPart] = useState<Part>('complaints');
  const [view, setView] = useState<ComplaintView>('open');
  const [cases, setCases] = useState<readonly ComplaintLine[]>();
  const [assignees, setAssignees] = useState<Readonly<Record<string, string>>>({});
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const [siteId, setSiteId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [blocks, setBlocks] = useState<readonly RoadBlockLine[]>();
  const [inspections, setInspections] = useState<readonly SiteNoteLine[]>();
  const [mismatches, setMismatches] = useState<readonly MismatchLine[]>();
  const [day, setDay] = useState('');
  const [refused, setRefused] = useState<{ readonly day: string; readonly sites: readonly RefusedScansAtSite[] }>();
  const [month, setMonth] = useState('');
  const [ranking, setRanking] = useState<{ readonly month: string; readonly sites: readonly RankedSiteLine[] }>();
  const [attendantId, setAttendantId] = useState('');
  const [rating, setRating] = useState<AttendantRating>();

  const optional = (text: string) => (text.trim() === '' ? undefined : text.trim());
  /** The narrowest place typed: a site, else a zone, else a district; the server checks the reader's scope over it. */
  const place = (): PlaceQuery => (siteId.trim() ? { siteId: siteId.trim() } : zoneId.trim() ? { zoneId: zoneId.trim() } : { districtId: districtId.trim() });
  const showCases = async (shown: ComplaintView) => {
    setView(shown);
    setCases(await client.complaints(shown));
  };
  const handled = async (work: Promise<ComplaintLine>, done: string) => {
    await work;
    await showCases(view);
    return done;
  };
  const reasonOf = (caseId: string) => reasons[caseId] ?? '';
  const caseTone = (state: ComplaintLine['state']): PillTone => ({ filed: 'warning' as const, assigned: 'accent' as const, upheld: 'success' as const, dismissed: 'neutral' as const })[state];
  const caseState = (state: ComplaintLine['state']) =>
    ({ filed: label('Waiting', 'في الانتظار'), assigned: label('Assigned', 'مسندة'), upheld: label('Upheld', 'مؤيدة'), dismissed: label('Dismissed', 'مرفوضة') })[state];

  useEffect(() => {
    if (focused && part === 'complaints') void run(() => showCases(view));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inbox is read again each time it comes into view
  }, [focused, part]);

  return (
    <Page onRefresh={part === 'complaints' ? () => void run(() => showCases(view)) : undefined}>
      <Choices value={part} onChange={next => { setPart(next); setNotice(undefined); }} options={[
        { value: 'complaints', label: label('Complaints', 'الشكاوى'), icon: 'chatbox-ellipses-outline' },
        { value: 'place', label: label('Reports of a place', 'بلاغات مكان'), icon: 'location-outline' },
        { value: 'ranking', label: label('Most chosen sites', 'المواقف الأكثر اختيارًا'), icon: 'podium-outline' },
        { value: 'rating', label: label('Attendant rating', 'تقييم سايس'), icon: 'star-outline' },
      ]} />
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />

      {part === 'complaints' && (
        <Section>
          <Choices disabled={busy} value={view} onChange={shown => void run(() => showCases(shown))} options={[
            { value: 'open', label: label('Waiting', 'في الانتظار') },
            { value: 'decided', label: label('Decided', 'تم البت') },
          ]} />
          {cases === undefined && busy && <Loading rows={2} />}
          {cases?.length === 0 && <Empty icon="chatbox-ellipses-outline" title={label('No complaints.', 'لا توجد شكاوى.')} />}
          {cases?.map(line => (
            <Panel key={line.caseId}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <Text variant="heading">{line.kind === 'driver report' ? label('Driver report', 'بلاغ سائق') : label('Staff complaint', 'شكوى موظف')}</Text>
                  <Text variant="caption" tone="muted">
                    {shortRef(line.siteId ?? line.districtId ?? '')}
                    {line.aboutPersonId ? `  ·  ${label('about', 'بخصوص')} ${shortRef(line.aboutPersonId)}` : ''}
                    {`  ·  ${moment(line.filedAt, language)}`}
                  </Text>
                </View>
                <Pill label={caseState(line.state)} tone={caseTone(line.state)} />
              </View>
              <Text>{line.text}</Text>
              <Text variant="caption" tone="faint">
                {label('Decided by', 'يقرر')} {line.handledBy === 'chair' ? label('the Chair', 'الرئيس') : label('the member', 'العضو')}
                {line.assignedTo ? `  ·  ${label('with', 'لدى')} ${shortRef(line.assignedTo)}` : ''}
              </Text>
              {line.decisionReason && <Text tone="muted">{line.decisionReason}</Text>}
              {(line.state === 'filed' || line.state === 'assigned') && (
                <>
                  <Field label={label('Give it to (inspector or member reference)', 'أسندها إلى (معرف مفتش أو عضو)')} value={assignees[line.caseId] ?? ''} editable={!busy}
                    onChangeText={text => setAssignees({ ...assignees, [line.caseId]: text })} />
                  <Button kind="secondary" compact icon="person-add-outline" disabled={busy} label={label('Assign', 'أسند')}
                    onPress={() => void run(() => handled(client.assignComplaint(line.caseId, (assignees[line.caseId] ?? '').trim()), label('Assigned.', 'تم الإسناد.')))} />
                  <Field label={label('Reason', 'السبب')} value={reasonOf(line.caseId)} editable={!busy} autoCapitalize="sentences"
                    onChangeText={text => setReasons({ ...reasons, [line.caseId]: text })} />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button compact icon="checkmark" disabled={busy} label={label('Uphold', 'أيِّد الشكوى')}
                      onPress={() => void run(() => handled(client.decideComplaint(line.caseId, 'upheld', reasonOf(line.caseId)), label('Upheld.', 'تم التأييد.')))} />
                    <Button compact kind="secondary" icon="close" disabled={busy} label={label('Dismiss', 'ارفض الشكوى')}
                      onPress={() => void run(() => handled(client.decideComplaint(line.caseId, 'dismissed', reasonOf(line.caseId)), label('Dismissed.', 'تم الرفض.')))} />
                    {line.handledBy === 'member' && (
                      <Button compact kind="secondary" icon="arrow-up-outline" disabled={busy} label={label('Pass to the Chair', 'أحِلها إلى الرئيس')}
                        onPress={() => void run(() => handled(client.escalateComplaint(line.caseId, reasonOf(line.caseId)), label('Passed to the Chair.', 'أُحيلت إلى الرئيس.')))} />
                    )}
                  </View>
                </>
              )}
            </Panel>
          ))}
        </Section>
      )}

      {part === 'place' && (
        <>
          <Section hint={label('Type a site, or a zone, or a district.', 'اكتب موقفًا أو منطقة فرعية أو منطقة.')}>
            <Panel>
              <Field label={label('Site id', 'رقم الموقف')} value={siteId} onChangeText={setSiteId} editable={!busy} />
              <Field label={label('Zone id', 'رقم المنطقة الفرعية')} value={zoneId} onChangeText={setZoneId} editable={!busy} />
              <Field label={label('District id', 'رقم المنطقة')} value={districtId} onChangeText={setDistrictId} editable={!busy} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button compact kind="secondary" icon="trail-sign-outline" disabled={busy} label={label('Road blocks', 'إغلاقات الطرق')} onPress={() => void run(async () => setBlocks(await client.roadBlocks(place())))} />
                <Button compact kind="secondary" icon="clipboard-outline" disabled={busy} label={label('Inspection reports', 'تقارير التفتيش')} onPress={() => void run(async () => setInspections(await client.inspectionReports(place())))} />
                <Button compact kind="secondary" icon="git-compare-outline" disabled={busy} label={label('Mismatch reports', 'بلاغات عدم التطابق')} onPress={() => void run(async () => setMismatches(await client.mismatchReports(place())))} />
              </View>
            </Panel>
          </Section>

          {blocks && (
            <Section title={label('Road blocks', 'إغلاقات الطرق')}>
              {blocks.length === 0 && <Text tone="muted">{label('No road blocks.', 'لا توجد إغلاقات.')}</Text>}
              {blocks.map(block => (
                <Panel key={block.reportId}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">{block.text}</Text>
                      <Text variant="caption" tone="muted">{label('Site', 'الموقف')} {shortRef(block.siteId)}  ·  {moment(block.at, language)}  ·  {shortRef(block.by)}</Text>
                    </View>
                    <Pill label={roadBlockWord(block.state, language).text} tone={roadBlockWord(block.state, language).tone} />
                  </View>
                  {block.state === 'confirmed' && (
                    <>
                      <Field label={label('Why the road is open again', 'لماذا فُتح الطريق')} value={reasonOf(block.reportId)} editable={!busy} autoCapitalize="sentences"
                        onChangeText={text => setReasons({ ...reasons, [block.reportId]: text })} />
                      <Button kind="secondary" icon="checkmark-done-outline" disabled={busy} label={label('Clear the block', 'ارفع الإغلاق')} onPress={() => void run(async () => {
                        await client.clearRoadBlock(block.reportId, reasonOf(block.reportId));
                        setBlocks(await client.roadBlocks(place()));
                        return label('Cleared. The site takes tickets again.', 'رُفع الإغلاق. الموقف يقبل التذاكر مجددًا.');
                      })} />
                    </>
                  )}
                </Panel>
              ))}
            </Section>
          )}

          {inspections && (
            <Section title={label('Inspection reports', 'تقارير التفتيش')}>
              {inspections.length === 0 ? <Text tone="muted">{label('No inspection reports.', 'لا توجد تقارير تفتيش.')}</Text> : (
                <List>
                  {inspections.map(report => (
                    <Row key={report.reportId} title={<Text>{report.text}</Text>} subtitle={`${moment(report.at, language)}  ·  ${shortRef(report.siteId)}  ·  ${shortRef(report.by)}`} />
                  ))}
                </List>
              )}
            </Section>
          )}

          {mismatches && (
            <Section title={label('Mismatch reports', 'بلاغات عدم التطابق')}>
              {mismatches.length === 0 ? <Text tone="muted">{label('No mismatches.', 'لا يوجد عدم تطابق.')}</Text> : (
                <List>
                  {mismatches.map(report => (
                    <Row key={report.reportId}
                      title={report.kind === 'car without ticket' ? label('Car with no ticket', 'سيارة بلا تذكرة') : label('Ticket with no car', 'تذكرة بلا سيارة')}
                      subtitle={`${moment(report.reportedAt, language)}  ·  ${shortRef(report.siteId)}  ·  ${shortRef(report.ticketId ?? report.carRef)}${report.text ? `\n${report.text}` : ''}`} />
                  ))}
                </List>
              )}
            </Section>
          )}

          <Section title={label('Refused scans (SR9)', 'المسح المرفوض (SR9)')}>
            <Panel>
              <Field label={label('Day', 'اليوم')} value={day} onChangeText={setDay} editable={!busy} keyboardType="numbers-and-punctuation" hint={label('YYYY-MM-DD, blank for today', 'YYYY-MM-DD، فارغ لليوم')} />
              <Button kind="secondary" icon="close-circle-outline" disabled={busy} label={label('Show refused scans', 'اعرض المسح المرفوض')} onPress={() => void run(async () => setRefused(await client.refusedScans(place(), optional(day))))} />
            </Panel>
            {refused && refused.sites.length === 0 && <Text tone="muted">{label(`No refused scans on ${refused.day}.`, `لا يوجد مسح مرفوض يوم ${refused.day}.`)}</Text>}
            {refused && refused.sites.length > 0 && (
              <List>
                {refused.sites.map(site => (
                  <Row key={site.siteId} title={`${label('Site', 'الموقف')} ${shortRef(site.siteId)}`}
                    subtitle={`${label('entry', 'دخول')} ${site.entry}  ·  ${label('exit', 'خروج')} ${site.exit}\n${Object.entries(site.byRefusal).map(([refusal, count]) => `${refusal} ${count}`).join(', ')}`}
                    trailing={<Text variant="heading" tone="danger">{site.total}</Text>} />
                ))}
              </List>
            )}
          </Section>
        </>
      )}

      {part === 'ranking' && (
        <Section hint={label('A member ranks their district; the Chair may leave the district blank for all.', 'العضو يرتب منطقته؛ ويمكن للرئيس ترك المنطقة فارغة للكل.')}>
          <Panel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <View style={{ flexGrow: 1, flexBasis: 160 }}>
                <Field label={label('Month', 'الشهر')} value={month} onChangeText={setMonth} editable={!busy} keyboardType="numbers-and-punctuation" hint={label('YYYY-MM, blank for this month', 'YYYY-MM، فارغ للشهر الحالي')} />
              </View>
              <View style={{ flexGrow: 1, flexBasis: 160 }}>
                <Field label={label('District id', 'رقم المنطقة')} value={districtId} onChangeText={setDistrictId} editable={!busy} />
              </View>
            </View>
            <Button kind="secondary" icon="podium-outline" disabled={busy} label={label('Rank the sites', 'رتّب المواقف')} onPress={() => void run(async () => setRanking(await client.siteRanking(optional(districtId), optional(month))))} />
          </Panel>
          {ranking && ranking.sites.length === 0 && <Text tone="muted">{label('No visits in this month.', 'لا توجد زيارات في هذا الشهر.')}</Text>}
          {ranking && ranking.sites.length > 0 && (
            <List>
              {ranking.sites.map(site => (
                <Row key={site.siteId} leading={<Text variant="label" tone="faint" style={{ width: 22 }}>{site.rank}</Text>} title={site.label}
                  subtitle={site.visitsPerSpace === null ? shortRef(site.siteId) : `${site.visitsPerSpace} ${label('per space', 'لكل مكان')}`}
                  trailing={<Text variant="bodyStrong">{site.visits} {label('visits', 'زيارات')}</Text>} />
              ))}
            </List>
          )}
        </Section>
      )}

      {part === 'rating' && (
        <Section>
          <Panel>
            <Field label={label('Attendant reference', 'معرف السايس')} value={attendantId} onChangeText={setAttendantId} editable={!busy} />
            <Button kind="secondary" icon="star-outline" disabled={busy} label={label('Show the rating', 'اعرض التقييم')} onPress={() => void run(async () => setRating(await client.attendantRating(attendantId.trim())))} />
          </Panel>
          {rating && (
            <Panel>
              {rating.average === null
                ? <Text tone="muted">{label('No ratings yet.', 'لا توجد تقييمات بعد.')}</Text>
                : <Stat large label={`${rating.ratings} ${label('ratings', 'تقييمات')}`} value={`${rating.average.toFixed(1)} / 5`} />}
            </Panel>
          )}
        </Section>
      )}
    </Page>
  );
}
