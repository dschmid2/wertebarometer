import { TRANSLATION_LOCALES, type Translations } from '@kb/shared';
import { useT } from '../i18n';

const LOCALE_NAMES = { fr: 'Französisch', it: 'Italienisch' } as const;

export interface TranslationField<F extends string> {
  key: F;
  label: string;
  maxLength: number;
  multiline?: boolean;
}

/**
 * Eingabefelder für die französische und italienische Fassung eines Inhalts
 * (Anforderung 13). Leere Felder fallen beim Anzeigen auf Deutsch zurück.
 */
export function TranslationFields<F extends string>({
  fields,
  value,
  onChange,
  open,
}: {
  fields: TranslationField<F>[];
  value: Translations<F>;
  onChange: (next: Translations<F>) => void;
  open?: boolean;
}) {
  const t = useT();
  const set = (locale: (typeof TRANSLATION_LOCALES)[number], key: F, text: string) =>
    onChange({ ...value, [locale]: { ...value[locale], [key]: text } });
  const filled = TRANSLATION_LOCALES.filter((l) =>
    fields.some((f) => (value[l]?.[f.key] ?? '').trim() !== ''),
  );

  return (
    <details className="translations" open={open}>
      <summary>
        {t('Übersetzungen')}{' '}
        <span className="muted small">
          ({filled.length > 0 ? filled.map((l) => l.toUpperCase()).join(', ') : t('keine')})
        </span>
      </summary>
      <div className="translation-grid">
        {TRANSLATION_LOCALES.map((l) => (
          <fieldset key={l} lang={l}>
            <legend>{t(LOCALE_NAMES[l])}</legend>
            {fields.map((f) => (
              <label key={f.key}>
                {t(f.label)}
                {f.multiline ? (
                  <textarea
                    value={value[l]?.[f.key] ?? ''}
                    maxLength={f.maxLength}
                    rows={2}
                    onChange={(e) => set(l, f.key, e.target.value)}
                  />
                ) : (
                  <input
                    value={value[l]?.[f.key] ?? ''}
                    maxLength={f.maxLength}
                    onChange={(e) => set(l, f.key, e.target.value)}
                  />
                )}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </details>
  );
}
