import { DriverHome } from './features/driver/DriverHome';
import { AttendantHome } from './features/attendant/AttendantHome';
import { InspectorHome } from './features/inspector/InspectorHome';
import { CommitteeHome } from './features/committee/CommitteeHome';
import { PricesAndApprovals } from './features/committee/PricesAndApprovals';
import { AttendantsAndTickets } from './features/committee/AttendantsAndTickets';
import { StaffReports } from './features/staff/StaffReports';
import { ComplaintsAndReports } from './features/committee/ComplaintsAndReports';
import { DashboardHome } from './features/dashboard/DashboardHome';
import { InspectorPriority } from './features/inspector/InspectorPriority';
import type { ComponentType } from 'react';

export type Mode = 'driver' | 'attendant' | 'inspector' | 'committee';
export type Language = 'en' | 'ar';
export interface ScreenProps {
  readonly language: Language;
  readonly token: string;
}
interface Screen {
  readonly key: string;
  readonly role: Mode;
  readonly title: Record<Language, string>;
  readonly component: ComponentType<ScreenProps>;
}

export const screens: readonly Screen[] = [
  { key: 'driver-home', role: 'driver', title: { en: 'Driver', ar: 'سائق' }, component: DriverHome },
  { key: 'attendant-home', role: 'attendant', title: { en: 'Attendant', ar: 'سايس' }, component: AttendantHome },
  { key: 'inspector-home', role: 'inspector', title: { en: 'Inspector', ar: 'مفتش' }, component: InspectorHome },
  { key: 'committee-home', role: 'committee', title: { en: 'Committee', ar: 'اللجنة' }, component: CommitteeHome },
  { key: 'attendant-reports', role: 'attendant', title: { en: 'Reports', ar: 'البلاغات' }, component: StaffReports },
  { key: 'inspector-reports', role: 'inspector', title: { en: 'Reports', ar: 'البلاغات' }, component: StaffReports },
  { key: 'inspector-priority', role: 'inspector', title: { en: 'Priority list', ar: 'قائمة الأولوية' }, component: InspectorPriority },
  { key: 'committee-dashboard', role: 'committee', title: { en: 'Money check', ar: 'مراجعة النقد' }, component: DashboardHome },
  { key: 'committee-prices', role: 'committee', title: { en: 'Prices & approvals', ar: 'الأسعار والموافقات' }, component: PricesAndApprovals },
  { key: 'committee-attendants', role: 'committee', title: { en: 'Attendants & tickets', ar: 'السايس والتذاكر' }, component: AttendantsAndTickets },
  { key: 'committee-reports', role: 'committee', title: { en: 'Complaints & reports', ar: 'الشكاوى والبلاغات' }, component: ComplaintsAndReports },
];
