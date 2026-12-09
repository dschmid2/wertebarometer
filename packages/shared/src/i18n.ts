/**
 * Mehrsprachigkeit (Anforderung 13).
 *
 * Deutsch ist die Ausgangssprache: Texte der Oberfläche und Meldungen des Servers stehen im Code
 * auf Deutsch und dienen zugleich als Schlüssel für die Übersetzungskataloge (`FR`, `IT`).
 * Fehlt eine Übersetzung, bleibt der deutsche Text stehen.
 */
import { z } from 'zod';
import { FR } from './i18n/fr.js';
import { IT } from './i18n/it.js';

export const LOCALES = ['de', 'fr', 'it'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'de';

/** Sprachen, in die Inhalte (Werte, Fokussätze, Fragen) übersetzt werden. */
export const TRANSLATION_LOCALES = ['fr', 'it'] as const;
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  de: 'Deutsch',
  fr: 'Français',
  it: 'Italiano',
};

export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);

/** Sprache aus einem Header- oder Browserwert (`it-CH`, `de`, …), sonst Deutsch. */
export function parseLocale(v: unknown): Locale {
  if (typeof v !== 'string') return DEFAULT_LOCALE;
  const base = v.trim().slice(0, 2).toLowerCase();
  return isLocale(base) ? base : DEFAULT_LOCALE;
}

const CATALOGS: Record<Exclude<Locale, 'de'>, Record<string, string>> = { fr: FR, it: IT };

/** Übersetzungskatalog einer Sprache (für Tests und Werkzeuge). */
export const catalogOf = (locale: Exclude<Locale, 'de'>) => CATALOGS[locale];

function interpolate(text: string, params?: Record<string, string | number>): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** Übersetzt einen deutschen Text; Platzhalter `{name}` werden ersetzt. */
export function translate(
  locale: Locale,
  de: string,
  params?: Record<string, string | number>,
): string {
  const text = locale === 'de' ? de : (CATALOGS[locale][de] ?? de);
  return interpolate(text, params);
}

/**
 * Übersetzt eine Meldung des Servers. Zusammengesetzte Meldungen der Form „Einleitung: Grund“
 * werden in beiden Teilen übersetzt, wenn die ganze Meldung nicht im Katalog steht.
 */
export function translateMessage(locale: Locale, message: string): string {
  if (locale === 'de') return message;
  const whole = CATALOGS[locale][message];
  if (whole) return whole;
  const i = message.indexOf(': ');
  if (i > 0) {
    const head = CATALOGS[locale][message.slice(0, i)];
    if (head) return `${head}: ${translateMessage(locale, message.slice(i + 2))}`;
  }
  return message;
}

// ---------------------------------------------------------------------------
// Übersetzungen von Inhalten
// ---------------------------------------------------------------------------

/** Übersetzungen eines Inhalts: je Sprache die übersetzten Felder, z. B. `{ it: { text } }`. */
export type Translations<F extends string> = Partial<
  Record<TranslationLocale, Partial<Record<F, string>>>
>;

/**
 * Zod-Schema für Übersetzungen mit Höchstlängen je Feld. Leere Felder werden entfernt,
 * damit „keine Übersetzung“ immer als fehlendes Feld gespeichert ist. Fehlt das Objekt ganz,
 * bleibt das Ergebnis `undefined`: Bestehende Übersetzungen werden dann nicht verändert.
 */
export function translationsSchema<F extends string>(fields: Record<F, number>) {
  const shape = Object.fromEntries(
    Object.entries(fields).map(([f, max]) => [
      f,
      z
        .string()
        .max(max as number, `Die Übersetzung darf höchstens ${max} Zeichen lang sein.`)
        .optional(),
    ]),
  ) as Record<F, z.ZodOptional<z.ZodString>>;
  const perLocale = z.object(shape).optional();
  return z
    .object(Object.fromEntries(TRANSLATION_LOCALES.map((l) => [l, perLocale])))
    .optional()
    .transform((t): Translations<F> | undefined => {
      if (t === undefined) return undefined;
      const out: Translations<F> = {};
      for (const l of TRANSLATION_LOCALES) {
        const entry = (t as Record<string, Record<string, string | undefined> | undefined>)?.[l];
        if (!entry) continue;
        const cleaned = Object.fromEntries(
          Object.entries(entry)
            .map(([k, v]) => [k, (v ?? '').trim()] as const)
            .filter(([, v]) => v !== ''),
        ) as Partial<Record<F, string>>;
        if (Object.keys(cleaned).length > 0) out[l] = cleaned;
      }
      return out;
    });
}

/** Text eines Inhalts in der gewünschten Sprache, sonst der deutsche Text. */
export function localized<F extends string>(
  locale: Locale,
  de: string,
  translations: Translations<F> | null | undefined,
  field: F,
): string {
  if (locale === 'de') return de;
  return translations?.[locale]?.[field]?.trim() || de;
}
