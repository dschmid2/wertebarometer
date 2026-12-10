import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark, Wordmark } from '../BrandMark';
import { auth, authConfigError } from '../lib/auth';
import { t, tx, useT } from '../i18n';
import { LanguageSwitch } from '../LanguageSwitch';

export function LoginPage() {
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(() => {
    const notice = sessionStorage.getItem('kb-login-notice');
    sessionStorage.removeItem('kb-login-notice');
    return notice ? t(notice) : null;
  });
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'forgot' | 'sent'>('login');

  if (!auth) {
    return (
      <main className="page narrow">
        <BrandMark size={40} />
        <h1>{t('Wertebarometer')}</h1>
        <p className="error">{authConfigError}</p>
      </main>
    );
  }

  const requestReset = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await auth!.requestPasswordReset(email);
    setBusy(false);
    if (res.ok) setMode('sent');
    else setError(t('Zu viele Anfragen. Bitte warten Sie einen Moment.'));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await auth!.signIn(email, password);
    setBusy(false);
    // Generische Meldung ohne Angabe, welches Feld falsch war (1.2).
    if (!res.ok) {
      setError(
        res.code === 'rate_limited'
          ? t('Zu viele Anmeldeversuche. Bitte warten Sie einen Moment.')
          : t('Die Anmeldedaten sind ungültig.'),
      );
    }
  };

  return (
    <div className="login">
      <section className="login-hero">
        <div className="login-hero-top">
          <Wordmark />
          <LanguageSwitch />
        </div>
        <div>
          <span className="eyebrow">{t('Unternehmenswerte messen')}</span>
          <h1>{tx('Wie {gelebt} sind eure Werte?', { gelebt: <em>{t('gelebt')}</em> })}</h1>
          <p>
            {t(
              'Das Wertebarometer zeigt, wie Unternehmenswerte im Daily Business wirken – aus Sicht jeder einzelnen Person, des Teams, der vorgesetzten Person und der Leitung.',
            )}
          </p>
          <Link to="/so-funktionierts" className="login-more">
            {t("So funktioniert's →")}
          </Link>
        </div>
        <svg className="login-shapes" viewBox="0 0 27 27" aria-hidden="true">
          <rect width="12" height="12" fill="#FF6A3D" />
          <circle cx="21" cy="6" r="6" fill="#D4F53C" />
          <rect y="15" width="12" height="12" fill="#fff" fillOpacity=".12" />
          <rect x="15" y="15" width="12" height="12" fill="#FF6A3D" fillOpacity=".55" />
        </svg>
      </section>
      <main className="login-form">
        {mode === 'sent' ? (
          <div className="form card">
            <div>
              <span className="eyebrow">{t('Passwort vergessen')}</span>
              <h2>{t('E-Mail unterwegs')}</h2>
            </div>
            <p role="status">
              {tx(
                'Falls zu {email} ein Konto besteht, erhalten Sie in Kürze eine E-Mail mit einem Link zum Festlegen eines neuen Passworts. Der Link ist eine Stunde gültig.',
                { email: <strong>{email}</strong> },
              )}
            </p>
            <button type="button" className="secondary" onClick={() => setMode('login')}>
              {t('Zur Anmeldung')}
            </button>
          </div>
        ) : mode === 'forgot' ? (
          <form key="forgot" className="form card" onSubmit={requestReset}>
            <div>
              <span className="eyebrow">{t('Passwort vergessen')}</span>
              <h2>{t('Neues Passwort anfordern')}</h2>
            </div>
            <label>
              {t('E-Mail')}
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy}>
              {busy ? t('Senden …') : t('Link senden')}
            </button>
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setError(null);
                setMode('login');
              }}
            >
              {t('Zurück zur Anmeldung')}
            </button>
          </form>
        ) : (
          <form key="login" className="form card" onSubmit={submit}>
            <div>
              <span className="eyebrow">{t('Administration')}</span>
              <h2>{t('Anmelden')}</h2>
            </div>
            <label>
              {t('E-Mail')}
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              {t('Passwort')}
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy}>
              {busy ? t('Anmelden …') : t('Anmelden')}
            </button>
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setError(null);
                setMode('forgot');
              }}
            >
              {t('Passwort vergessen?')}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
