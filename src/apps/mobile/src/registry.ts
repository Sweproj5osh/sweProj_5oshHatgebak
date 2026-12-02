import type { ComponentType } from 'react';
import { AlertsScreen } from './features/driver/AlertsScreen';
import { BadgeScan } from './features/driver/BadgeScan';
import { CarsScreen } from './features/driver/CarsScreen';
import { ParkScreen } from './features/driver/ParkScreen';
import { PrivacyScreen } from './features/driver/PrivacyScreen';
import { TicketsScreen } from './features/driver/TicketsScreen';
import { AssistedTicket } from './features/attendant/AssistedTicket';
import { AttendantDeposits } from './features/attendant/AttendantDeposits';
import { CarsAndCash } from './features/attendant/CarsAndCash';
import { ShiftScreen } from './features/attendant/ShiftScreen';
import { InspectorHome } from './features/inspector/InspectorHome';
import { InspectorPriority } from './features/inspector/InspectorPriority';
import { PlateLookUp } from './features/inspector/PlateLookUp';
import { StaffReports } from './features/staff/StaffReports';
import { CommitteeHome } from './features/committee/CommitteeHome';
import { PricesAndApprovals } from './features/committee/PricesAndApprovals';
import { AttendantsAndTickets } from './features/committee/AttendantsAndTickets';
import { ComplaintsAndReports } from './features/committee/ComplaintsAndReports';
import { AuditLog } from './features/dashboard/AuditLog';
import { DashboardHome } from './features/dashboard/DashboardHome';
import type { IconName, Language } from './ui';

export type { Language } from './ui';
export type Mode = 'driver' | 'attendant' | 'inspector' | 'committee';
export interface ScreenProps {
  readonly language: Language;
  readonly token: string;
  /** True while the screen is the one on show; a screen reads the server when it comes into view and stops polling when it leaves. */
  readonly focused: boolean;
}
interface Screen {
  readonly key: string;
  readonly role: Mode;
  readonly title: Record<Language, string>;
  /** A shorter name for the bottom tab bar, when the title is too long for it. */
  readonly tab?: Record<Language, string>;
  readonly icon: IconName;
  readonly component: ComponentType<ScreenProps>;
}

/** Every screen of the app, one line each; the shell shows a role's screens as its tabs, in this order. */
export const screens: readonly Screen[] = [
  { key: 'driver-park', role: 'driver', title: { en: 'Park', ar: 'اركن' }, icon: 'parking', component: ParkScreen },
  { key: 'driver-tickets', role: 'driver', title: { en: 'Tickets', ar: 'التذاكر' }, icon: 'ticket-outline', component: TicketsScreen },
  { key: 'driver-cars', role: 'driver', title: { en: 'My cars', ar: 'سياراتي' }, tab: { en: 'Cars', ar: 'السيارات' }, icon: 'car-outline', component: CarsScreen },
  { key: 'driver-alerts', role: 'driver', title: { en: 'Alerts', ar: 'التنبيهات' }, icon: 'notifications-outline', component: AlertsScreen },
  { key: 'driver-badge', role: 'driver', title: { en: 'Check a badge', ar: 'تحقق من شارة' }, icon: 'id-card-outline', component: BadgeScan },
  { key: 'driver-privacy', role: 'driver', title: { en: 'Privacy', ar: 'الخصوصية' }, icon: 'shield-checkmark-outline', component: PrivacyScreen },
  { key: 'attendant-shift', role: 'attendant', title: { en: 'My shift', ar: 'ورديتي' }, tab: { en: 'Shift', ar: 'الوردية' }, icon: 'time-outline', component: ShiftScreen },
  { key: 'attendant-cash', role: 'attendant', title: { en: 'Cars and cash', ar: 'السيارات والنقد' }, tab: { en: 'Cash', ar: 'النقد' }, icon: 'cash-outline', component: CarsAndCash },
  { key: 'attendant-assisted', role: 'attendant', title: { en: 'Assisted ticket', ar: 'تذكرة بمساعدة' }, tab: { en: 'Assist', ar: 'مساعدة' }, icon: 'hand-left-outline', component: AssistedTicket },
  { key: 'attendant-deposits', role: 'attendant', title: { en: 'Deposits', ar: 'الإيداعات' }, icon: 'wallet-outline', component: AttendantDeposits },
  { key: 'attendant-reports', role: 'attendant', title: { en: 'Reports', ar: 'البلاغات' }, icon: 'flag-outline', component: StaffReports },
  { key: 'inspector-priority', role: 'inspector', title: { en: 'Priority list', ar: 'قائمة الأولوية' }, tab: { en: 'Priority', ar: 'الأولوية' }, icon: 'alert-circle-outline', component: InspectorPriority },
  { key: 'inspector-deposits', role: 'inspector', title: { en: 'Cash deposits', ar: 'إيداعات النقد' }, tab: { en: 'Deposits', ar: 'الإيداعات' }, icon: 'wallet-outline', component: InspectorHome },
  { key: 'inspector-plate', role: 'inspector', title: { en: 'Plate look-up', ar: 'البحث عن لوحة' }, tab: { en: 'Plates', ar: 'اللوحات' }, icon: 'search-outline', component: PlateLookUp },
  { key: 'inspector-reports', role: 'inspector', title: { en: 'Reports', ar: 'البلاغات' }, icon: 'flag-outline', component: StaffReports },
  { key: 'committee-sites', role: 'committee', title: { en: 'Sites', ar: 'المواقف' }, icon: 'map-outline', component: CommitteeHome },
  { key: 'committee-prices', role: 'committee', title: { en: 'Prices and approvals', ar: 'الأسعار والموافقات' }, tab: { en: 'Prices', ar: 'الأسعار' }, icon: 'pricetags-outline', component: PricesAndApprovals },
  { key: 'committee-attendants', role: 'committee', title: { en: 'Attendants and tickets', ar: 'السايس والتذاكر' }, tab: { en: 'Staff', ar: 'السايس' }, icon: 'people-outline', component: AttendantsAndTickets },
  { key: 'committee-reports', role: 'committee', title: { en: 'Complaints and reports', ar: 'الشكاوى والبلاغات' }, tab: { en: 'Reports', ar: 'البلاغات' }, icon: 'chatbox-ellipses-outline', component: ComplaintsAndReports },
  { key: 'committee-dashboard', role: 'committee', title: { en: 'Money check', ar: 'مراجعة النقد' }, tab: { en: 'Money', ar: 'النقد' }, icon: 'bar-chart-outline', component: DashboardHome },
  { key: 'committee-audit', role: 'committee', title: { en: 'Audit log', ar: 'سجل المراجعة' }, tab: { en: 'Audit', ar: 'المراجعة' }, icon: 'reader-outline', component: AuditLog },
];
