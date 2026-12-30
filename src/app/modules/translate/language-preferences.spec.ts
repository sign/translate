import {
  DETECT_LANGUAGE_STORAGE_VALUE,
  loadStoredLanguagePreferences,
  parseLocaleTag,
  resolveInitialLanguagePreferences,
  saveSignedLanguagePreference,
  saveSpokenLanguagePreference,
  SIGNED_LANGUAGE_STORAGE_KEY,
  SPOKEN_LANGUAGE_STORAGE_KEY,
  suggestSignedLanguageForSpoken,
} from './language-preferences';

const SUPPORTED_SIGNED = [
  'ase',
  'gsg',
  'fsl',
  'bfi',
  'ils',
  'sgg',
  'ssr',
  'slf',
  'isr',
  'ssp',
  'jos',
  'csl',
  'nzs',
  'asq',
  'gss-cy',
  'gss',
  'ise',
  'jsl',
  'bzs',
  'psr',
  'aed',
  'mfs',
  'tsm',
];

const SUPPORTED_SPOKEN = ['en', 'de', 'fr', 'es', 'it', 'el', 'pt', 'tr', 'zh', 'ja', 'ar', 'he', 'tl'];

describe('language-preferences (#248 & #247)', () => {
  beforeEach(() => {
    if ('window' in globalThis) {
      localStorage.removeItem(SPOKEN_LANGUAGE_STORAGE_KEY);
      localStorage.removeItem(SIGNED_LANGUAGE_STORAGE_KEY);
    }
  });

  afterEach(() => {
    if ('window' in globalThis) {
      localStorage.removeItem(SPOKEN_LANGUAGE_STORAGE_KEY);
      localStorage.removeItem(SIGNED_LANGUAGE_STORAGE_KEY);
    }
  });

  it('parses standard, underscore, and script-subtag BCP-47 locale tags', () => {
    expect(parseLocaleTag('en-GB')).toEqual({language: 'en', region: 'gb'});
    expect(parseLocaleTag('de_AT')).toEqual({language: 'de', region: 'at'});
    expect(parseLocaleTag('zh-Hant-HK')).toEqual({language: 'zh', region: 'hk'});
    expect(parseLocaleTag('es-419')).toEqual({language: 'es', region: null});
    expect(parseLocaleTag('fil-PH')).toEqual({language: 'tl', region: 'ph'});
    expect(parseLocaleTag('nb-NO')).toEqual({language: 'no', region: 'no'});
    expect(parseLocaleTag('nn-NO')).toEqual({language: 'no', region: 'no'});
    expect(parseLocaleTag('mo-MD')).toEqual({language: 'ro', region: 'md'});
  });

  it('suggests regional sign languages when browser locale carries a matching country subtag', () => {
    expect(suggestSignedLanguageForSpoken('en', SUPPORTED_SIGNED, ['en-GB', 'en-US'])).toBe('bfi');
    expect(suggestSignedLanguageForSpoken('en', SUPPORTED_SIGNED, ['en-NZ'])).toBe('nzs');
    expect(suggestSignedLanguageForSpoken('de', SUPPORTED_SIGNED, ['de-AT'])).toBe('asq');
    expect(suggestSignedLanguageForSpoken('de', SUPPORTED_SIGNED, ['de-CH'])).toBe('sgg');
    expect(suggestSignedLanguageForSpoken('fr', SUPPORTED_SIGNED, ['fr-CH'])).toBe('ssr');
    expect(suggestSignedLanguageForSpoken('es', SUPPORTED_SIGNED, ['es-MX'])).toBe('mfs');
    expect(suggestSignedLanguageForSpoken('es', SUPPORTED_SIGNED, ['es-AR'])).toBe('aed');
    expect(suggestSignedLanguageForSpoken('pt', SUPPORTED_SIGNED, ['pt-PT'])).toBe('psr');
    expect(suggestSignedLanguageForSpoken('it', SUPPORTED_SIGNED, ['it-CH'])).toBe('slf');
    expect(suggestSignedLanguageForSpoken('el', SUPPORTED_SIGNED, ['el-CY'])).toBe('gss-cy');
  });

  it('falls back to primary national sign languages when no regional subtag matches (#247)', () => {
    expect(suggestSignedLanguageForSpoken('fr', SUPPORTED_SIGNED, ['en-US'])).toBe('fsl');
    expect(suggestSignedLanguageForSpoken('de', SUPPORTED_SIGNED, ['en-US'])).toBe('gsg');
    expect(suggestSignedLanguageForSpoken('es', SUPPORTED_SIGNED, ['en-US'])).toBe('ssp');
    expect(suggestSignedLanguageForSpoken('it', SUPPORTED_SIGNED, ['en-US'])).toBe('ise');
    expect(suggestSignedLanguageForSpoken('el', SUPPORTED_SIGNED, ['en-US'])).toBe('gss');
    expect(suggestSignedLanguageForSpoken('pt', SUPPORTED_SIGNED, ['en-US'])).toBe('bzs');
    expect(suggestSignedLanguageForSpoken('tr', SUPPORTED_SIGNED, ['en-US'])).toBe('tsm');
    expect(suggestSignedLanguageForSpoken(null, SUPPORTED_SIGNED, ['en-US'])).toBeNull();
  });

  it('resolves initial languages with URL > localStorage > browser locale > fallback precedence (#248)', () => {
    // Browser locale default when storage and URL are empty
    const fromLocale = resolveInitialLanguagePreferences({
      supportedSpokenLanguages: SUPPORTED_SPOKEN,
      supportedSignedLanguages: SUPPORTED_SIGNED,
      locales: ['fr-CH', 'fr', 'en-US'],
      stored: {},
    });
    expect(fromLocale).toEqual({
      spokenLanguage: 'fr',
      signedLanguage: 'ssr',
      hasExplicitSignedPreference: false,
    });

    // Stored preferences override browser locale
    const fromStorage = resolveInitialLanguagePreferences({
      supportedSpokenLanguages: SUPPORTED_SPOKEN,
      supportedSignedLanguages: SUPPORTED_SIGNED,
      locales: ['fr-FR'],
      stored: {spokenLanguage: 'tr', signedLanguage: 'tsm'},
    });
    expect(fromStorage).toEqual({
      spokenLanguage: 'tr',
      signedLanguage: 'tsm',
      hasExplicitSignedPreference: true,
    });

    // URL query parameters override stored preferences
    const fromUrl = resolveInitialLanguagePreferences({
      urlSpokenLanguage: 'de',
      urlSignedLanguage: 'gsg',
      supportedSpokenLanguages: SUPPORTED_SPOKEN,
      supportedSignedLanguages: SUPPORTED_SIGNED,
      locales: ['fr-FR'],
      stored: {spokenLanguage: 'tr', signedLanguage: 'tsm'},
    });
    expect(fromUrl).toEqual({
      spokenLanguage: 'de',
      signedLanguage: 'gsg',
      hasExplicitSignedPreference: true,
    });
  });

  it('persists and reloads spoken (including Detect language null) and signed preferences in localStorage', () => {
    if (!('window' in globalThis)) {
      return;
    }
    saveSpokenLanguagePreference(null);
    saveSignedLanguagePreference('fsl');
    expect(localStorage.getItem(SPOKEN_LANGUAGE_STORAGE_KEY)).toBe(DETECT_LANGUAGE_STORAGE_VALUE);
    expect(loadStoredLanguagePreferences(SUPPORTED_SPOKEN, SUPPORTED_SIGNED)).toEqual({
      spokenLanguage: null,
      signedLanguage: 'fsl',
    });
  });
});
