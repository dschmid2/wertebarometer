import type { Locale } from '@kb/shared';
import { marked } from 'marked';
import { Link } from 'react-router-dom';
import de from '../../../../docs/wertebarometer.md?raw';
import fr from '../../../../docs/wertebarometer.fr.md?raw';
import it from '../../../../docs/wertebarometer.it.md?raw';
import { Wordmark } from '../BrandMark';
import { useLocale, useT } from '../i18n';
import { LanguageSwitch } from '../LanguageSwitch';

// Quellen: docs/wertebarometer*.md (auch für die kulturarchitekt.ch-Website), je Sprache eine Datei
const HTML: Record<Locale, string> = {
  de: marked.parse(de, { async: false }),
  fr: marked.parse(fr, { async: false }),
  it: marked.parse(it, { async: false }),
};

/** Beschreibung von Zweck und Ablauf des Wertebarometers in der aktuellen Sprache. */
export function HowItWorksArticle() {
  const { locale } = useLocale();
  return <article className="prose" dangerouslySetInnerHTML={{ __html: HTML[locale] }} />;
}

/** Öffentliche Seite „So funktioniert's“ (ohne Anmeldung erreichbar). */
export function InfoPage() {
  const t = useT();
  return (
    <div className="survey">
      <header className="survey-header info-header">
        <Link to="/admin" className="wordmark" aria-label={t('Wertebarometer – zur Anmeldung')}>
          <Wordmark />
        </Link>
        <span className="spacer" />
        <LanguageSwitch />
        <Link to="/admin" className="info-back">
          {t('Zur Anmeldung')}
        </Link>
      </header>
      <main className="page">
        <HowItWorksArticle />
      </main>
    </div>
  );
}
