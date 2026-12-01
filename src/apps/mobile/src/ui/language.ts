import { createContext, useContext } from 'react';

export type Language = 'en' | 'ar';

/** The language the shell chose; the kit reads it for direction and its own few words. */
export const LanguageContext = createContext<Language>('en');

export function useLanguage(): Language {
  return useContext(LanguageContext);
}

/** The label in the screen's language. */
export function labeller(language: Language) {
  return (english: string, arabic: string) => (language === 'ar' ? arabic : english);
}

const locale = (language: Language) => (language === 'ar' ? 'ar-EG' : 'en-GB');

/** An amount the server answered, in Egyptian pounds; the app only formats it. */
export function money(amount: number | null | undefined, language: Language): string {
  if (amount === null || amount === undefined) return language === 'ar' ? 'لا رسوم بعد' : 'No fee yet';
  const figure = amount.toLocaleString(locale(language));
  return language === 'ar' ? `${figure} جنيه` : `EGP ${figure}`;
}

/** A server time, shown in the phone's clock zone; the phone never decides a time (Rule I). */
export function moment(iso: string, language: Language, part: 'date' | 'time' | 'both' = 'both'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = { day: 'numeric', month: 'short' } as const;
  const time = { hour: '2-digit', minute: '2-digit' } as const;
  if (part === 'date') return date.toLocaleDateString(locale(language), { ...day, year: 'numeric' });
  if (part === 'time') return date.toLocaleTimeString(locale(language), time);
  return date.toLocaleString(locale(language), { ...day, ...time });
}

/** A long server reference cut to its first characters, so a row stays readable; the full one is in the detail. */
export function shortRef(reference: string): string {
  return reference.length > 10 ? reference.slice(0, 8) : reference;
}

/** The fixed sentences the shared clients answer for a failure, in Arabic; a server refusal word stays as sent. */
const ARABIC_FAILURES: Readonly<Record<string, string>> = {
  'No connection. Nothing was sent; check the signal and try again.': 'لا يوجد اتصال. لم يُرسل شيء؛ تحقق من الإشارة وحاول مرة أخرى.',
  'Connection lost. Nothing was saved on this phone; try again.': 'انقطع الاتصال. لم يُحفظ شيء على هذا الهاتف؛ حاول مرة أخرى.',
  'This action is unavailable on the server.': 'هذا الإجراء غير متاح على الخادم.',
  'The request could not be completed.': 'تعذر إكمال الطلب.',
  'Server access required': 'يلزم الاتصال بالخادم.',
};

export function failureText(text: string, language: Language): string {
  return language === 'ar' ? (ARABIC_FAILURES[text] ?? text) : text;
}
