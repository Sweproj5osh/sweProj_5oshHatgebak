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
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../controls';
import type { ScreenProps } from '../../registry';
import { serverAddress } from '../../server-address';
import { Field, labeller, Notice, Section, useActions } from './screen-kit';

/**
 * The committee's complaints and reports screen (Marcelino's slice of the team work plan, ADR-32): the complaints inbox
 * with assignment, escalation and decision; road blocks, inspection and mismatch reports of a place; the refused scans
 * of a day (SR9); the sites ranked by visits in a month (SR11); and an attendant's rating. The server decides who may
 * and what is valid (Rule A); the screen shows its answer.
 */
export function ComplaintsAndReports({ token, language }: ScreenProps) {
  const address = serverAddress();
  const client = useMemo(() => (address ? createReportsClient(fetchHandle(address), token) : undefined), [address, token]);
  return client ? <ReportsScreen client={client} language={language} /> : <Text>Server address required.</Text>;
}

const LINE = { gap: 6, borderTopWidth: 1, borderColor: '#d5ddd9', paddingTop: 8 } as const;

function ReportsScreen({ client, language }: { client: ReportsClient; language: ScreenProps['language'] }) {
  const label = labeller(language);
  const { busy, notice, run } = useActions();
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

  const field = (name: string, value: string, change: (text: string) => void) => <Field name={name} value={value} onChange={change} editable={!busy} />;
  const action = (name: string, work: () => Promise<string | void>) => <Button label={name} disabled={busy} onPress={() => void run(work)} />;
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

  return (
    <>
      <Notice text={notice} />

      <Section title={label('Complaints', 'الشكاوى')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['open', 'decided'] as const).map((shown) => (
          <Button key={shown} label={`${view === shown && cases ? '✓ ' : ''}${shown === 'open' ? label('Waiting', 'في الانتظار') : label('Decided', 'تم البت')}`} disabled={busy} onPress={() => void run(() => showCases(shown))} />
        ))}
      </View>
      {cases?.length === 0 && <Text>{label('No complaints.', 'لا توجد شكاوى.')}</Text>}
      {cases?.map((line) => (
        <View key={line.caseId} style={LINE}>
          <Text style={{ fontWeight: '600' }}>
            {line.kind === 'driver report' ? label('Driver report', 'بلاغ سائق') : label('Staff complaint', 'شكوى موظف')} · {line.siteId ?? line.districtId ?? ''}
            {line.aboutPersonId ? ` · ${label('about', 'بخصوص')} ${line.aboutPersonId}` : ''}
          </Text>
          <Text>{line.text}</Text>
          <Text>
            {new Date(line.filedAt).toLocaleString(language)} · {line.state} · {label('decided by', 'يقرر')} {line.handledBy === 'chair' ? label('the Chair', 'الرئيس') : label('the member', 'العضو')}
            {line.assignedTo ? ` · ${label('with', 'لدى')} ${line.assignedTo}` : ''}
          </Text>
          {line.decisionReason && <Text>{line.decisionReason}</Text>}
          {(line.state === 'filed' || line.state === 'assigned') && (
            <>
              <Field name={label('Give it to (inspector or member reference)', 'أسندها إلى (معرف مفتش أو عضو)')} value={assignees[line.caseId] ?? ''} onChange={(text) => setAssignees({ ...assignees, [line.caseId]: text })} editable={!busy} />
              {action(label('Assign', 'أسند'), () => handled(client.assignComplaint(line.caseId, (assignees[line.caseId] ?? '').trim()), label('Assigned.', 'تم الإسناد.')))}
              <Field name={label('Reason', 'السبب')} value={reasonOf(line.caseId)} onChange={(text) => setReasons({ ...reasons, [line.caseId]: text })} editable={!busy} />
              {line.handledBy === 'member' && action(label('Pass to the Chair', 'أحِلها إلى الرئيس'), () => handled(client.escalateComplaint(line.caseId, reasonOf(line.caseId)), label('Passed to the Chair.', 'أُحيلت إلى الرئيس.')))}
              {action(label('Uphold', 'أيِّد الشكوى'), () => handled(client.decideComplaint(line.caseId, 'upheld', reasonOf(line.caseId)), label('Upheld.', 'تم التأييد.')))}
              {action(label('Dismiss', 'ارفض الشكوى'), () => handled(client.decideComplaint(line.caseId, 'dismissed', reasonOf(line.caseId)), label('Dismissed.', 'تم الرفض.')))}
            </>
          )}
        </View>
      ))}

      <Section title={label('Reports of a place', 'بلاغات مكان')} />
      <Text>{label('Type a site, or a zone, or a district.', 'اكتب موقفًا أو منطقة فرعية أو منطقة.')}</Text>
      {field(label('Site id', 'رقم الموقف'), siteId, setSiteId)}
      {field(label('Zone id', 'رقم المنطقة الفرعية'), zoneId, setZoneId)}
      {field(label('District id', 'رقم المنطقة'), districtId, setDistrictId)}
      {action(label('Show road blocks', 'اعرض إغلاقات الطرق'), async () => setBlocks(await client.roadBlocks(place())))}
      {blocks?.length === 0 && <Text>{label('No road blocks.', 'لا توجد إغلاقات.')}</Text>}
      {blocks?.map((block) => (
        <View key={block.reportId} style={LINE}>
          <Text style={{ fontWeight: '600' }}>{block.siteId} · {block.state} · {new Date(block.at).toLocaleString(language)}</Text>
          <Text>{block.text} ({block.by})</Text>
          {block.state === 'confirmed' && (
            <>
              <Field name={label('Why the road is open again', 'لماذا فُتح الطريق')} value={reasonOf(block.reportId)} onChange={(text) => setReasons({ ...reasons, [block.reportId]: text })} editable={!busy} />
              {action(label('Clear the block', 'ارفع الإغلاق'), async () => {
                await client.clearRoadBlock(block.reportId, reasonOf(block.reportId));
                setBlocks(await client.roadBlocks(place()));
                return label('Cleared. The site takes tickets again.', 'رُفع الإغلاق. الموقف يقبل التذاكر مجددًا.');
              })}
            </>
          )}
        </View>
      ))}
      {action(label('Show inspection reports', 'اعرض تقارير التفتيش'), async () => setInspections(await client.inspectionReports(place())))}
      {inspections?.length === 0 && <Text>{label('No inspection reports.', 'لا توجد تقارير تفتيش.')}</Text>}
      {inspections?.map((report) => (
        <Text key={report.reportId}>• {new Date(report.at).toLocaleString(language)} · {report.siteId} · {report.by}: {report.text}</Text>
      ))}
      {action(label('Show mismatch reports', 'اعرض بلاغات عدم التطابق'), async () => setMismatches(await client.mismatchReports(place())))}
      {mismatches?.length === 0 && <Text>{label('No mismatches.', 'لا يوجد عدم تطابق.')}</Text>}
      {mismatches?.map((report) => (
        <Text key={report.reportId}>
          • {new Date(report.reportedAt).toLocaleString(language)} · {report.siteId} · {report.kind === 'car without ticket' ? label('car with no ticket', 'سيارة بلا تذكرة') : label('ticket with no car', 'تذكرة بلا سيارة')} · {report.ticketId ?? report.carRef}
          {report.text ? ` · ${report.text}` : ''}
        </Text>
      ))}
      {field(label('Day for refused scans (YYYY-MM-DD, blank for today)', 'يوم المسح المرفوض (YYYY-MM-DD، فارغ لليوم)'), day, setDay)}
      {action(label('Show refused scans', 'اعرض المسح المرفوض'), async () => setRefused(await client.refusedScans(place(), optional(day))))}
      {refused && refused.sites.length === 0 && <Text>{label(`No refused scans on ${refused.day}.`, `لا يوجد مسح مرفوض يوم ${refused.day}.`)}</Text>}
      {refused?.sites.map((site) => (
        <Text key={site.siteId}>
          • {site.siteId}: {site.total} ({label('entry', 'دخول')} {site.entry}, {label('exit', 'خروج')} {site.exit}) · {Object.entries(site.byRefusal).map(([refusal, count]) => `${refusal} ${count}`).join(', ')}
        </Text>
      ))}

      <Section title={label('Sites drivers chose most', 'المواقف الأكثر اختيارًا')} />
      {field(label('Month (YYYY-MM, blank for this month)', 'الشهر (YYYY-MM، فارغ للشهر الحالي)'), month, setMonth)}
      {action(label('Rank the sites (district above, blank for all: the Chair)', 'رتّب المواقف (المنطقة أعلاه، فارغ للكل: الرئيس)'), async () => setRanking(await client.siteRanking(optional(districtId), optional(month))))}
      {ranking?.sites.map((site) => (
        <Text key={site.siteId}>
          {site.rank}. {site.label} ({site.siteId}) · {site.visits} {label('visits', 'زيارات')}{site.visitsPerSpace === null ? '' : ` · ${site.visitsPerSpace} ${label('per space', 'لكل مكان')}`}
        </Text>
      ))}

      <Section title={label('An attendant\'s rating', 'تقييم سايس')} />
      {field(label('Attendant reference', 'معرف السايس'), attendantId, setAttendantId)}
      {action(label('Show the rating', 'اعرض التقييم'), async () => setRating(await client.attendantRating(attendantId.trim())))}
      {rating && (
        <Text>
          {rating.average === null ? label('No ratings yet.', 'لا توجد تقييمات بعد.') : `${rating.average.toFixed(1)} / 5 · ${rating.ratings} ${label('ratings', 'تقييمات')}`}
        </Text>
      )}
    </>
  );
}
