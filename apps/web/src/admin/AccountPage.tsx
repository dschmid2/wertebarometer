import {
  LOCALES,
  LOCALE_LABELS,
  PASSWORD_MAX,
  PASSWORD_MIN,
  validatePasswordChange,
  type Locale,
} from '@kb/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { BrandMark } from '../BrandMark';
import { auth, type AuthErrorCode, type AuthResult, type PasswordLinkType } from '../lib/auth';
import { useAuth } from './auth';
import { t, useLocale, useT } from '../i18n';
import { apiFetch } from '../lib/api';

/** Übersetzt die vereinheitlichten Fehlercodes des Anmeldedienstes in verständliche Meldungen. */
function authMessage(code: AuthErrorCode): string {
  switch (code) {
    case 'weak_password':
      return t(
        'Das Passwort ist zu schwach. Verwenden Sie ein längeres Passwort mit Buchstaben, Ziffern und Sonderzeichen.',
      );
    case 'same_password':
      return t('Das neue Passwort muss sich vom bisherigen unterscheiden.');
    case 'rate_limited':
      return t('Zu viele Versuche. Bitte warten Sie einen Moment und versuchen Sie es erneut.');
    case 'link_invalid':
      return t('Der Link ist abgelaufen oder ungültig. Bitte fordern Sie einen neuen an.');
    default:
      return t('Das Passwort konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.');
  }
}

/**
 * Formular für ein neues Passwort; mit `withCurrent` zusätzlich das aktuelle Passwort
 * (Passwort ändern), sonst nur neues Passwort (Passwort über einen Link festlegen).
 */
function PasswordForm({
  email,
  withCurrent,
  submitLabel,
  onSubmit,
  onDone,
}: {
  email: string;
  withCurrent: boolean;
  submitLabel: string;
  onSubmit: (current: string, next: string) => Promise<AuthResult>;
  onDone: () => void;
}) {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const found = validatePasswordChange({ current: withCurrent ? current : null, next, repeat });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const res = await onSubmit(current, next);
      if (!res.ok) {
        if (withCurrent && res.code === 'invalid_credentials') {
          setErrors({ current: t('Das aktuelle Passwort ist falsch.') });
        } else {
          setMessage(authMessage(res.code));
        }
        return;
      }
      setCurrent('');
      setNext('');
      setRepeat('');
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form panel narrow-form" onSubmit={submit} noValidate>
      {/* Für Passwort-Manager: zugehöriger Benutzername */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      {withCurrent && (
        <label>
          {t('Aktuelles Passwort')}
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            aria-invalid={!!errors.current}
          />
          {errors.current && <span className="field-error">{t(errors.current)}</span>}
        </label>
      )}
      <label>
        {t('Neues Passwort ({min}–{max} Zeichen)', { min: PASSWORD_MIN, max: PASSWORD_MAX })}
        <input
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          aria-invalid={!!errors.next}
        />
        {errors.next && <span className="field-error">{t(errors.next)}</span>}
      </label>
      <label>
        {t('Neues Passwort wiederholen')}
        <input
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          aria-invalid={!!errors.repeat}
        />
        {errors.repeat && <span className="field-error">{t(errors.repeat)}</span>}
      </label>
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? t('Speichern …') : submitLabel}
        </button>
      </div>
    </form>
  );
}

/** Sprache der Oberfläche, im Profil gespeichert (13.2). */
function LanguageSetting() {
  const t = useT();
  const qc = useQueryClient();
  const { locale, setLocale } = useLocale();
  const [error, setError] = useState<string | null>(null);
  const change = async (next: Locale) => {
    setError(null);
    const previous = locale;
    setLocale(next);
    try {
      await apiFetch('/admin/me/settings', { method: 'PUT', body: { locale: next } });
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      setLocale(previous);
      setError((e as Error).message);
    }
  };
  return (
    <div className="form panel narrow-form">
      <label>
        {t('Sprache')}
        <select value={locale} onChange={(e) => void change(e.target.value as Locale)}>
          {LOCALES.map((l) => (
            <option key={l} value={l} lang={l}>
              {LOCALE_LABELS[l]}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">
        {t('Gilt für die Administration auf allen Geräten, auf denen Sie angemeldet sind.')}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Profil: Sprache (13.2) und Passwort ändern (Anforderung 1.7, 1.8). */
export function AccountPage() {
  const t = useT();
  const { session } = useAuth();
  const email = session?.user.email ?? '';
  const [done, setDone] = useState(false);

  return (
    <section>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{t('Konto')}</span>
          <h1>{t('Profil')}</h1>
          <p className="muted">
            {t('Angemeldet als')} <strong>{email}</strong>
          </p>
        </div>
      </div>
      <h2>{t('Sprache')}</h2>
      <LanguageSetting />
      <h2>{t('Passwort ändern')}</h2>
      {done && (
        <p className="success" role="status">
          {t('Ihr Passwort wurde geändert. Andere angemeldete Geräte wurden abgemeldet.')}
        </p>
      )}
      <PasswordForm
        email={email}
        withCurrent
        submitLabel={t('Passwort ändern')}
        onSubmit={(current, next) => {
          setDone(false);
          return auth!.changePassword(current, next);
        }}
        onDone={() => setDone(true)}
      />
    </section>
  );
}

/**
 * Passwort festlegen nach Einladung oder „Passwort vergessen“ (1.9). Wird vor allen anderen
 * Bereichen angezeigt; je nach Anbieter mit oder ohne bestehende Sitzung.
 */
export function SetPasswordPage({ type, onDone }: { type: PasswordLinkType; onDone: () => void }) {
  const t = useT();
  const { session } = useAuth();
  return (
    <main className="page narrow">
      <BrandMark size={40} />
      <span className="eyebrow">{t('Konto')}</span>
      <h1>{type === 'invite' ? t('Willkommen') : t('Neues Passwort')}</h1>
      <p className="info">
        {type === 'invite'
          ? t('Legen Sie ein Passwort fest, damit Sie sich künftig anmelden können.')
          : t('Legen Sie ein neues Passwort fest.')}
      </p>
      <PasswordForm
        email={session?.user.email ?? ''}
        withCurrent={false}
        submitLabel={t('Passwort festlegen')}
        onSubmit={(_current, next) => auth!.setPasswordFromLink(next)}
        onDone={onDone}
      />
    </main>
  );
}
