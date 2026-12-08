export const locales = {
  en: { dir: 'ltr', tag: 'en-TN' },
  fr: { dir: 'ltr', tag: 'fr-TN' },
  ar: { dir: 'rtl', tag: 'ar-TN' },
} as const;
export type Locale = keyof typeof locales;
const english = {
  signIn: 'Sign in',
  startSelling: 'Start selling',
  tagline: 'Your content. Your audience. Your business.',
  loading: 'Loading…',
  retry: 'Try again',
  previous: 'Previous',
  next: 'Next',
};
type Message = keyof typeof english;
const catalogs: Record<Locale, Partial<Record<Message, string>>> = {
  en: english,
  fr: {
    signIn: 'Se connecter',
    startSelling: 'Commencer à vendre',
    loading: 'Chargement…',
    retry: 'Réessayer',
    previous: 'Précédent',
    next: 'Suivant',
  },
  ar: {
    signIn: 'تسجيل الدخول',
    startSelling: 'ابدأ البيع',
    loading: 'جارٍ التحميل…',
    retry: 'إعادة المحاولة',
    previous: 'السابق',
    next: 'التالي',
  },
};
let active: Locale = 'en';
export const t = (key: Message, locale: Locale = active) => catalogs[locale][key] ?? english[key];
/** Only expose a language selector after all screen catalogs are translated. */
export function setLocale(code: Locale) {
  active = code;
  document.documentElement.lang = code;
  document.documentElement.dir = locales[code].dir;
}
