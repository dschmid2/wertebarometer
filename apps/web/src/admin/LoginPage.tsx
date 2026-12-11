import { PASSWORD_MAX, PASSWORD_MIN } from '@kb/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark, Wordmark } from '../BrandMark';
import { auth, authConfigError, type AuthErrorCode } from '../lib/auth';
import { t, tx, useT } from '../i18n';
import { LanguageSwitch } from '../LanguageSwitch';

/** Meldungen zu Registrierung und Bestätigungscode (19.1). */
function signUpMessage(code: AuthErrorCode): string {
  switch (code) {
    case 'email_taken':
      return t('Zu dieser E-Mail-Adresse gibt es bereits ein Konto. Bitte melden Sie sich an.');
    case 'weak_password':
      return t('Das Passwort muss {min} bis {max} Zeichen lang sein.', {
        min: PASSWORD_MIN,
        max: PASSWORD_MAX,
      });
    case 'code_invalid':
      return t('Der Code ist ungültig oder abgelaufen. Fordern Sie einen neuen Code an.');
    case 'rate_limited':
      return t('Zu viele Versuche. Bitte warten Sie einen Moment und versuchen Sie es erneut.');
    case 'signup_disabled':
      return t('Die Registrierung ist zurzeit nicht möglich.');
    default:
      return t('Das hat nicht geklappt. Bitte versuchen Sie es erneut.');
  }
}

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
  const [mode, setMode] = useState<'login' | 'forgot' | 'sent' | 'signup' | 'verify'>('login');
  const [repeat, setRepeat] = useState('');
  const [code, setCode] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const go = (m: typeof mode) => {
    setError(null);
    setInfo(null);
    setMode(m);
  };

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
    // Konto noch nicht bestätigt: neuen Code schicken und Eingabe anbieten (19.1).
    if (!res.ok && res.code === 'email_not_verified') {
      await auth!.resendVerification(email);
      go('verify');
      setInfo(
        t(
          'Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse. Wir haben Ihnen einen neuen Code geschickt.',
        ),
      );
      return;
    }
    // Generische Meldung ohne Angabe, welches Feld falsch war (1.2).
    if (!res.ok) {
      setError(
        res.code === 'rate_limited'
          ? t('Zu viele Anmeldeversuche. Bitte warten Sie einen Moment.')
          : t('Die Anmeldedaten sind ungültig.'),
      );
    }
  };

  const signUp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      setError(signUpMessage('weak_password'));
      return;
    }
    if (password !== repeat) {
      setError(t('Die Passwörter stimmen nicht überein.'));
      return;
    }
    setBusy(true);
    const res = await auth!.signUp(email, password);
    setBusy(false);
    if (res.ok) go('verify');
    else setError(signUpMessage(res.code));
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await auth!.verifyEmail(email, code);
    if (!res.ok) {
      setBusy(false);
      setError(signUpMessage(res.code));
      return;
    }
    // Manche Anmeldedienste melden nach der Bestätigung nicht automatisch an.
    if (!(await auth!.getSession()) && password) await auth!.signIn(email, password);
    setBusy(false);
  };

  const resend = async () => {
    setError(null);
    const res = await auth!.resendVerification(email);
    if (res.ok) setInfo(t('Wir haben Ihnen einen neuen Code geschickt.'));
    else setError(signUpMessage(res.code));
  };

  const emailField = (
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
  );
  const errorBox = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );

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
        ) : mode === 'signup' ? (
          <form key="signup" className="form card" onSubmit={signUp}>
            <div>
              <span className="eyebrow">{t('Neu hier?')}</span>
              <h2>{t('Konto erstellen')}</h2>
            </div>
            <p className="muted small">
              {t(
                'Mit einem Konto legen Sie eine eigene Unternehmung an, erfassen Werte und Fragen und führen Umfragen durch. Weitere Personen laden Sie danach selbst ein.',
              )}
            </p>
            {emailField}
            <label>
              {t('Passwort ({min}–{max} Zeichen)', { min: PASSWORD_MIN, max: PASSWORD_MAX })}
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            <label>
              {t('Passwort wiederholen')}
              <input
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
                required
              />
            </label>
            {errorBox}
            <button type="submit" disabled={busy}>
              {busy ? t('Konto wird erstellt …') : t('Konto erstellen')}
            </button>
            <button type="button" className="link-button" onClick={() => go('login')}>
              {t('Schon ein Konto? Anmelden')}
            </button>
          </form>
        ) : mode === 'verify' ? (
          <form key="verify" className="form card" onSubmit={verify}>
            <div>
              <span className="eyebrow">{t('Konto erstellen')}</span>
              <h2>{t('E-Mail-Adresse bestätigen')}</h2>
            </div>
            {info ? (
              <p role="status">{info}</p>
            ) : (
              <p role="status">
                {tx('Wir haben einen Code an {email} geschickt. Geben Sie ihn hier ein.', {
                  email: <strong>{email}</strong>,
                })}
              </p>
            )}
            <label>
              {t('Code aus der E-Mail')}
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </label>
            {errorBox}
            <button type="submit" disabled={busy}>
              {busy ? t('Prüfen …') : t('Bestätigen')}
            </button>
            <button type="button" className="link-button" onClick={resend}>
              {t('Code erneut senden')}
            </button>
            <button type="button" className="link-button" onClick={() => go('login')}>
              {t('Zurück zur Anmeldung')}
            </button>
          </form>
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
            <button type="button" className="link-button" onClick={() => go('forgot')}>
              {t('Passwort vergessen?')}
            </button>
            <p className="login-signup">
              {t('Noch kein Konto?')}{' '}
              <button type="button" className="link-button" onClick={() => go('signup')}>
                {t('Konto erstellen')}
              </button>
            </p>
          </form>
        )}
      </main>
    </div>
  );
}
