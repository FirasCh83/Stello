import { describe, expect, it } from 'vitest';
import { locales, t } from '../../client/src/locale.js';
describe('locale registry', () => {
  it('defaults to English, falls back for missing copy, and identifies Arabic RTL', () => {
    expect(t('startSelling')).toBe('Start selling');
    expect(t('signIn', 'fr')).toBe('Se connecter');
    expect(t('tagline', 'ar')).toBe(t('tagline', 'en'));
    expect(locales.ar.dir).toBe('rtl');
  });
});
