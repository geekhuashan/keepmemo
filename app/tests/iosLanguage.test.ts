import { describe, expect, test } from 'bun:test';
import { initialIOSLanguage, iosLanguage } from '../src/lib/iosLanguage';
import { availableSettings } from '../src/lib/settingsCatalog';

describe('iOS startup language', () => {
  test('uses a bundled dictionary for regional language tags', () => {
    for (const language of ['zh', 'zh-CN', 'zh-Hans-CN', 'zh_TW', 'ZH-Hant-HK']) {
      expect(initialIOSLanguage(language, () => null)).toBe('zh');
    }
    for (const language of ['en', 'en-US', 'en_GB', 'fr-FR', 'ja-JP', '']) {
      expect(initialIOSLanguage(language, () => null)).toBe('en');
    }
  });

  test('an explicit selection wins over the system language on relaunch', () => {
    expect(initialIOSLanguage('zh-CN', () => 'en')).toBe('en');
    expect(initialIOSLanguage('en-GB', () => 'zh-tw')).toBe('zh');
  });

  test('old unsupported preferences or unavailable storage cannot block startup', () => {
    expect(initialIOSLanguage('zh-CN', () => 'ja')).toBe('zh');
    expect(initialIOSLanguage('zh-CN', () => { throw new Error('storage disabled'); })).toBe('zh');
    for (const value of [undefined, null, {}, 42, '', 'de', 'english']) expect(iosLanguage(value)).toBeUndefined();
  });

  test('language preferences remain discoverable on mobile without admin or desktop items', () => {
    const settings = availableSettings(false, false);
    expect(settings.find(item => item.key === 'prefer')?.keywords).toContain('language');
    expect(settings.some(item => item.key === 'hotkey' || item.requireAdmin)).toBe(false);
  });
});
