import {IANASignedLanguages} from '../../core/helpers/iana/languages';

export const SPOKEN_LANGUAGE_STORAGE_KEY = 'rylo.translate.spokenLanguage';
export const SIGNED_LANGUAGE_STORAGE_KEY = 'rylo.translate.signedLanguage';
export const DETECT_LANGUAGE_STORAGE_VALUE = '__detect__';

/**
 * National default overrides where `TranslationService.signedLanguages` lists
 * a regional dialect before the primary national sign language.
 */
const PRIMARY_SIGNED_OVERRIDES: Readonly<Record<string, string>> = {
  el: 'gss',
  it: 'ise',
};

const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  fil: 'tl',
  iw: 'he',
  in: 'id',
  ji: 'yi',
  jw: 'jv',
  mo: 'ro',
  nb: 'no',
  nn: 'no',
};

export interface ParsedLocale {
  language: string;
  region: string | null;
}

export interface InitialLanguagePreferences {
  spokenLanguage: string | null;
  signedLanguage: string;
  hasExplicitSignedPreference: boolean;
}

export function parseLocaleTag(tag: string): ParsedLocale {
  const cleaned = tag.trim().replace(/_/g, '-');
  if (!cleaned) {
    return {language: '', region: null};
  }
  const parts = cleaned.split('-').filter(Boolean);
  const rawLang = (parts[0] ?? '').toLowerCase();
  const language = LANGUAGE_ALIASES[rawLang] ?? rawLang;
  let region: string | null = null;
  for (let i = 1; i < parts.length; i++) {
    const sub = parts[i];
    if (/^[a-zA-Z]{2}$/.test(sub)) {
      region = sub.toLowerCase();
      break;
    }
  }
  return {language, region};
}

export function getBrowserLocales(): string[] {
  if (!('navigator' in globalThis)) {
    return [];
  }
  const list = Array.isArray(navigator.languages) ? [...navigator.languages] : [];
  if (navigator.language && !list.includes(navigator.language)) {
    list.push(navigator.language);
  }
  return list.filter(Boolean);
}

/**
 * Suggests the best supported sign language for a spoken language code, honoring
 * browser regional subtags (e.g. `en-GB` -> `bfi`, `de-AT` -> `asq`, `es-MX` -> `mfs`,
 * `it-CH` -> `slf`, `pt-PT` -> `psr`) before falling back to the primary sign language.
 */
export function suggestSignedLanguageForSpoken(
  spokenLanguage: string | null | undefined,
  supportedSignedLanguages: readonly string[],
  locales: readonly string[] = getBrowserLocales()
): string | null {
  if (!spokenLanguage) {
    return null;
  }
  const normalizedSpoken = (LANGUAGE_ALIASES[spokenLanguage.toLowerCase()] ?? spokenLanguage.toLowerCase()).trim();
  const supportedSet = new Set(supportedSignedLanguages);
  const candidates = IANASignedLanguages.filter(
    entry => entry.spoken === normalizedSpoken && supportedSet.has(entry.signed)
  );
  if (candidates.length === 0) {
    return null;
  }

  for (const rawLocale of locales) {
    const parsed = parseLocaleTag(rawLocale);
    if (parsed.language === normalizedSpoken && parsed.region) {
      const regional = candidates.find(entry => entry.country === parsed.region);
      if (regional) {
        return regional.signed;
      }
    }
  }

  const override = PRIMARY_SIGNED_OVERRIDES[normalizedSpoken];
  if (override && candidates.some(entry => entry.signed === override)) {
    return override;
  }

  const candidateCodes = new Set(candidates.map(entry => entry.signed));
  for (const code of supportedSignedLanguages) {
    if (candidateCodes.has(code)) {
      return code;
    }
  }

  return candidates[0].signed;
}

export function loadStoredLanguagePreferences(
  supportedSpokenLanguages: readonly string[],
  supportedSignedLanguages: readonly string[]
): {spokenLanguage?: string | null; signedLanguage?: string} {
  if (!('window' in globalThis)) {
    return {};
  }
  try {
    const result: {spokenLanguage?: string | null; signedLanguage?: string} = {};
    const rawSpoken = localStorage.getItem(SPOKEN_LANGUAGE_STORAGE_KEY);
    if (rawSpoken === DETECT_LANGUAGE_STORAGE_VALUE) {
      result.spokenLanguage = null;
    } else if (rawSpoken && supportedSpokenLanguages.includes(rawSpoken)) {
      result.spokenLanguage = rawSpoken;
    }

    const rawSigned = localStorage.getItem(SIGNED_LANGUAGE_STORAGE_KEY);
    if (rawSigned && supportedSignedLanguages.includes(rawSigned)) {
      result.signedLanguage = rawSigned;
    }
    return result;
  } catch {
    return {};
  }
}

export function saveSpokenLanguagePreference(language: string | null): void {
  if (!('window' in globalThis)) {
    return;
  }
  try {
    localStorage.setItem(SPOKEN_LANGUAGE_STORAGE_KEY, language === null ? DETECT_LANGUAGE_STORAGE_VALUE : language);
  } catch {
    // Ignore storage quota or private-browsing restrictions.
  }
}

export function saveSignedLanguagePreference(language: string): void {
  if (!('window' in globalThis) || !language) {
    return;
  }
  try {
    localStorage.setItem(SIGNED_LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Ignore storage quota or private-browsing restrictions.
  }
}

/**
 * Resolves initial spoken and signed languages using precedence:
 *   1. URL query parameters (`?spl=` / `?sil=`)
 *   2. Stored user selection in `localStorage`
 *   3. Browser locale preferences (`navigator.languages` / `navigator.language`)
 *   4. Default fallback (`en` -> `ase`)
 */
export function resolveInitialLanguagePreferences(options: {
  urlSpokenLanguage?: string | null;
  urlSignedLanguage?: string | null;
  supportedSpokenLanguages: readonly string[];
  supportedSignedLanguages: readonly string[];
  locales?: readonly string[];
  stored?: {spokenLanguage?: string | null; signedLanguage?: string};
}): InitialLanguagePreferences {
  const {
    urlSpokenLanguage,
    urlSignedLanguage,
    supportedSpokenLanguages,
    supportedSignedLanguages,
    locales = getBrowserLocales(),
    stored = loadStoredLanguagePreferences(supportedSpokenLanguages, supportedSignedLanguages),
  } = options;

  const fallbackSpoken = supportedSpokenLanguages[0] ?? 'en';
  const fallbackSigned = supportedSignedLanguages[0] ?? 'ase';

  let localeSpoken: string | null = null;
  for (const rawLocale of locales) {
    const {language} = parseLocaleTag(rawLocale);
    if (language && supportedSpokenLanguages.includes(language)) {
      localeSpoken = language;
      break;
    }
  }

  let spokenLanguage: string | null;
  if (urlSpokenLanguage && supportedSpokenLanguages.includes(urlSpokenLanguage)) {
    spokenLanguage = urlSpokenLanguage;
  } else if ('spokenLanguage' in stored) {
    spokenLanguage = stored.spokenLanguage ?? null;
  } else if (localeSpoken) {
    spokenLanguage = localeSpoken;
  } else {
    spokenLanguage = fallbackSpoken;
  }

  let signedLanguage: string;
  let hasExplicitSignedPreference = false;
  if (urlSignedLanguage && supportedSignedLanguages.includes(urlSignedLanguage)) {
    signedLanguage = urlSignedLanguage;
    hasExplicitSignedPreference = true;
  } else if (stored.signedLanguage) {
    signedLanguage = stored.signedLanguage;
    hasExplicitSignedPreference = true;
  } else {
    const basisSpoken = spokenLanguage ?? localeSpoken ?? fallbackSpoken;
    signedLanguage = suggestSignedLanguageForSpoken(basisSpoken, supportedSignedLanguages, locales) ?? fallbackSigned;
  }

  return {
    spokenLanguage,
    signedLanguage,
    hasExplicitSignedPreference,
  };
}
