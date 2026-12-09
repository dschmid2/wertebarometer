import { LOCALES, LOCALE_LABELS } from '@kb/shared';
import { useLocale, useT } from './i18n';

/**
 * Sprachwahl für Seiten ohne Profil (Anmeldung, Umfrage, Beschreibung). Angemeldete Benutzer
 * wählen ihre Sprache im Profil (13.2).
 */
export function LanguageSwitch({ onChange }: { onChange?: () => void }) {
  const { locale, setLocale } = useLocale();
  const t = useT();
  return (
    <div className="lang-switch" role="group" aria-label={t('Sprache')}>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          className={l === locale ? 'active' : ''}
          aria-pressed={l === locale}
          title={LOCALE_LABELS[l]}
          lang={l}
          onClick={() => {
            setLocale(l);
            onChange?.();
          }}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
