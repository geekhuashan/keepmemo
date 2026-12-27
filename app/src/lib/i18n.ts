import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import Backend from 'i18next-http-backend';
import LanguageDetector from 'i18next-browser-languagedetector';
import en from '../../public/locales/en/translation.json';
import zh from '../../public/locales/zh/translation.json';
import { initialIOSLanguage, isIOSApp } from './iosLanguage';
import dayjs from './dayjs';

i18n.on('languageChanged', language => {
  document.documentElement.lang = language;
  dayjs.locale(language.startsWith('zh') ? 'zh' : language);
});

// WKWebView can retry missing regional files for seconds. Keep the two iOS
// dictionaries in the binary and resolve them before the first React render.
if (!isIOSApp) i18n.use(Backend).use(LanguageDetector);

i18n.use(initReactI18next).init({
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  ...(isIOSApp ? {
    lng: initialIOSLanguage(),
    supportedLngs: ['zh', 'en'],
    resources: { zh: { translation: zh }, en: { translation: en } },
    initAsync: false,
  } : {
    backend: {
      loadPath: '/locales/{{lng}}/{{ns}}.json?v=keepmemo-1.8.10',
    },
    detection: {
      order: ['querystring', 'cookie', 'localStorage', 'navigator', 'htmlTag'],
      caches: ['localStorage', 'cookie'],
      lookupQuerystring: 'lng',
      lookupCookie: 'i18next',
      lookupLocalStorage: 'i18nextLng',
    }
  })
});

export default i18n;
