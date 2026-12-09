/**
 * Sprache der Oberfläche (Anforderung 13).
 *
 * Texte stehen im Code auf Deutsch und werden mit `t('…')` übersetzt; die Kataloge liegen in
 * `@kb/shared` (Deutsch ist zugleich der Schlüssel). Komponenten holen `t` über `useT()`, damit
 * sie beim Sprachwechsel neu zeichnen. Inhalte (Werte, Fragen) übersetzt `loc()`.
 */
import {
  DEFAULT_LOCALE,
  localized,
  parseLocale,
  translate,
  translateMessage,
  type Locale,
  type Translations,
} from '@kb/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const STORAGE_KEY = 'kb-locale';

function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return parseLocale(stored);
  } catch {
    // Speicher nicht verfügbar
  }
  return typeof navigator !== 'undefined' ? parseLocale(navigator.language) : DEFAULT_LOCALE;
}

/** Aktuelle Sprache; auch ausserhalb von Komponenten lesbar (z. B. für den API-Header). */
let current: Locale = initialLocale();
export const currentLocale = () => current;

function apply(locale: Locale) {
  current = locale;
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Speicher nicht verfügbar
  }
}
apply(current);

type Params = Record<string, string | number>;

/** Übersetzt einen deutschen Text in die aktuelle Sprache. */
export const t = (de: string, params?: Params) => translate(current, de, params);

/** Übersetzt eine Meldung des Servers bzw. des Anmeldedienstes (falls im Katalog). */
export const tMessage = (message: string) => translateMessage(current, message);

/** Text eines Inhalts (Wert, Fokussatz, Frage) in der aktuellen Sprache, sonst deutsch. */
export function loc<F extends string>(
  de: string,
  translations: Translations<F> | null | undefined,
  field: F,
): string {
  return localized(current, de, translations, field);
}

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

const LocaleContext = createContext<LocaleState>({ locale: current, setLocale: apply });

export function LocaleProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [locale, setState] = useState<Locale>(current);
  const setLocale = useCallback(
    (next: Locale) => {
      if (next === current) return;
      apply(next);
      setState(next);
      // Vom Server übersetzte Daten (Auswertung, Kampagnen) neu laden
      void qc.invalidateQueries();
    },
    [qc],
  );
  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export const useLocale = () => useContext(LocaleContext);

/** `t` für Komponenten: abonniert die Sprache, damit die Komponente beim Wechsel neu zeichnet. */
export function useT() {
  useContext(LocaleContext);
  return t;
}

/** Zahl im Format der aktuellen Sprache (Schweiz). */
export function formatNumber(n: number, digits = 2): string {
  return n.toLocaleString(`${current}-CH`, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Locale-Kennung für Datum und Zahlen, z. B. `fr-CH`. */
export const intlLocale = () => `${current}-CH`;

/**
 * Übersetzt einen Satz mit eingebetteten Elementen: Platzhalter `{name}` werden durch die
 * übergebenen Knoten ersetzt, z. B. `tx('Falls zu {email} …', { email: <strong>…</strong> })`.
 */
export function tx(de: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = translate(current, de).split(/\{(\w+)\}/);
  return parts.map((part, i) =>
    i % 2 === 1 ? <Fragment key={i}>{nodes[part] ?? `{${part}}`}</Fragment> : part,
  );
}
