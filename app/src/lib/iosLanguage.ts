import { platform } from '@tauri-apps/plugin-os';

export const isIOSApp = (() => {
  try {
    return platform() === 'ios';
  } catch {
    // The web build runs without Tauri's OS plugin.
    return false;
  }
})();

export function iosLanguage(value: unknown): 'en' | 'zh' | undefined {
  if (typeof value !== 'string') return;
  const language = value.toLowerCase().split(/[-_]/, 1)[0];
  if (language === 'zh' || language === 'en') return language;
}

export function initialIOSLanguage(
  deviceLanguage = navigator.language,
  readPreference = () => localStorage.getItem('userLanguage')
): 'en' | 'zh' {
  try {
    const saved = iosLanguage(readPreference());
    if (saved) return saved;
  } catch {
    // Storage can be unavailable on a first launch.
  }
  return iosLanguage(deviceLanguage) ?? 'en';
}
