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
import { StaffReports } from './features/staff/StaffReports';
import { ComplaintsAndReports } from './features/committee/ComplaintsAndReports';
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
