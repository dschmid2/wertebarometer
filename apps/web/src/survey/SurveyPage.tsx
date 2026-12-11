import {
  ITEM_TYPE_LABELS,
  RATING_MAX,
  RATING_MIN,
  type ItemType,
  type Perspective,
  type Translations,
} from '@kb/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Wordmark } from '../BrandMark';
import { ApiError, apiFetch } from '../lib/api';
import { loc, t, tx, useT } from '../i18n';
import { LanguageSwitch } from '../LanguageSwitch';

interface SurveyItem {
  id: string;
  text: string;
  itemType: ItemType;
  perspective: Perspective;
  translations?: Translations<'text'>;
  /** Ersatzfrage nach „Betrifft mich nicht“ (16.6). */
  extra?: boolean;
}

type ReplaceResult =
  { state: 'OK'; item: SurveyItem } | { state: 'NONE' | 'UNAVAILABLE' | 'ALREADY_PARTICIPATED' };

type OpenResult =
  | {
      state: 'OK';
      campaignId: string;
      title: string;
      items: SurveyItem[];
      poolSize: number;
      replacements: boolean;
    }
  | { state: 'UNAVAILABLE' }
  | { state: 'ALREADY_PARTICIPATED' };

type SubmitResult = { state: 'SUBMITTED' | 'UNAVAILABLE' | 'ALREADY_PARTICIPATED' };

type View =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'unavailable' }
  | { kind: 'already' }
  | { kind: 'done' }
  | { kind: 'error'; message: string }
  | {
      kind: 'survey';
      campaignId: string;
      title: string;
      items: SurveyItem[];
      poolSize: number;
      replacements: boolean;
    };

/** Perspektive als Kontext der Formulierung (8.2). */
const PERSPECTIVE_CONTEXT: Record<Perspective, string> = {
  SELBST: 'Über mich',
  TEAM: 'Über mein Team',
  FUEHRUNG: 'Über meinen Vorgesetzten',
  LEITUNG: 'Über die Leitung/GL',
};

// ---------------------------------------------------------------------------
// Teilnahmekennung (7.3, 7.4, 7.14): zufälliger Code im Local Storage und als Cookie
// ---------------------------------------------------------------------------

const CODE_KEY = 'kb-teilnahme';
const COOKIE = 'kb_teilnahme';

function readCookie(): string | null {
  const m = new RegExp(`(?:^|; )${COOKIE}=([^;]+)`).exec(document.cookie);
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Liefert die Teilnahmekennung dieses Browsers und hält Local Storage und Cookie synchron. */
function participantCode(): string {
  let code: string | null = null;
  try {
    code = localStorage.getItem(CODE_KEY);
  } catch {
    /* Local Storage gesperrt: Cookie genügt */
  }
  code ??= readCookie();
  code ??= `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '');
  try {
    localStorage.setItem(CODE_KEY, code);
  } catch {
    /* ignorieren */
  }
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE}=${encodeURIComponent(code)}; Max-Age=${60 * 60 * 24 * 400}; Path=/umfrage; SameSite=Lax${secure}`;
  return code;
}

// ---------------------------------------------------------------------------
// Zwischenstand nur im Browser (8.13, 8.14)
// ---------------------------------------------------------------------------

interface Draft {
  /** Bewertung 0,00–5,00 oder `null` für „Betrifft mich nicht“ (15.1); fehlt = unbeantwortet. */
  ratings: Record<string, number | null>;
  comments: Record<string, string>;
}

const draftKey = (campaignId: string) => `kb-umfrage-${campaignId}`;

function loadDraft(campaignId: string): Draft {
  try {
    const raw = localStorage.getItem(draftKey(campaignId));
    if (raw) return JSON.parse(raw) as Draft;
  } catch {
    /* kein Zwischenstand */
  }
  return { ratings: {}, comments: {} };
}

function saveDraft(campaignId: string, draft: Draft) {
  try {
    localStorage.setItem(draftKey(campaignId), JSON.stringify(draft));
  } catch {
    /* Speichern nicht möglich – die Umfrage funktioniert trotzdem */
  }
}

function clearDraft(campaignId: string) {
  try {
    localStorage.removeItem(draftKey(campaignId));
  } catch {
    /* ignorieren */
  }
}

// ---------------------------------------------------------------------------
// Seite
// ---------------------------------------------------------------------------

/** Anonyme Teilnahme über den öffentlichen Kampagnen-Link (Anforderung 7 und 8). */
export function SurveyPage() {
  const t = useT();
  const { linkToken = '' } = useParams();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const code = useMemo(() => participantCode(), []);

  const open = useCallback(async () => {
    try {
      const r = await apiFetch<OpenResult>(`/public/survey/${linkToken}/open`, {
        method: 'POST',
        body: { code },
      });
      if (r.state === 'OK') {
        setView({
          kind: 'survey',
          campaignId: r.campaignId,
          title: r.title,
          items: r.items,
          poolSize: r.poolSize,
          replacements: r.replacements,
        });
      } else setView({ kind: r.state === 'UNAVAILABLE' ? 'unavailable' : 'already' });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'INVALID_LINK') setView({ kind: 'invalid' });
      else setView({ kind: 'error', message: t('Die Umfrage konnte nicht geladen werden.') });
    }
  }, [linkToken, code]);

  useEffect(() => {
    void open();
  }, [open]);

  return (
    <div className="survey">
      <header className="survey-header">
        <Wordmark />
        <LanguageSwitch />
      </header>
      <main className="survey-main">
        {view.kind === 'loading' && <p className="muted">{t('Umfrage wird geladen …')}</p>}
        {view.kind === 'invalid' && (
          <Notice title={t('Ungültiger Link')}>
            {t(
              'Dieser Umfrage-Link ist ungültig oder wurde ersetzt. Bitte verwenden Sie den aktuellen Link, den Sie erhalten haben.',
            )}
          </Notice>
        )}
        {view.kind === 'unavailable' && (
          <Notice title={t('Umfrage nicht verfügbar')}>
            {t('Die Umfrage ist derzeit nicht verfügbar.')}
          </Notice>
        )}
        {view.kind === 'already' && (
          <Notice title={t('Bereits teilgenommen')}>
            {t('Sie haben an dieser Umfrage bereits teilgenommen. Vielen Dank für Ihre Antworten!')}
          </Notice>
        )}
        {view.kind === 'done' && (
          <Notice title={t('Vielen Dank!')}>
            {t(
              'Ihre Antworten wurden anonym gespeichert. Sie können dieses Fenster jetzt schliessen.',
            )}
          </Notice>
        )}
        {view.kind === 'error' && <Notice title={t('Fehler')}>{view.message}</Notice>}
        {view.kind === 'survey' && (
          <SurveyForm
            token={linkToken}
            code={code}
            campaignId={view.campaignId}
            title={view.title}
            items={view.items}
            poolSize={view.poolSize}
            replacements={view.replacements}
            onDone={() => setView({ kind: 'done' })}
            onState={(s) => setView({ kind: s === 'UNAVAILABLE' ? 'unavailable' : 'already' })}
            onReload={open}
          />
        )}
      </main>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="survey-notice panel" role="status">
      <h1>{title}</h1>
      <p>{children}</p>
    </section>
  );
}

function SurveyForm({
  token,
  code,
  campaignId,
  title,
  items: initialItems,
  poolSize,
  replacements,
  onDone,
  onState,
  onReload,
}: {
  token: string;
  code: string;
  campaignId: string;
  title: string;
  items: SurveyItem[];
  poolSize: number;
  replacements: boolean;
  onDone: () => void;
  onState: (s: 'UNAVAILABLE' | 'ALREADY_PARTICIPATED') => void;
  onReload: () => Promise<void>;
}) {
  const t = useT();
  const [items, setItems] = useState(initialItems);
  useEffect(() => setItems(initialItems), [initialItems]);
  const baseCount = items.filter((i) => !i.extra).length;
  const [draft, setDraft] = useState<Draft>(() => loadDraft(campaignId));
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cardRefs = useRef(new Map<string, HTMLElement>());

  useEffect(() => saveDraft(campaignId, draft), [campaignId, draft]);

  const rated = items.filter((i) => draft.ratings[i.id] !== undefined).length;

  /** Bei „Betrifft mich nicht“ eine Ersatzfrage anhängen (16.4); Fehler ändern nichts an der Antwort. */
  const requestReplacement = async (id: string) => {
    try {
      const r = await apiFetch<ReplaceResult>(`/public/survey/${token}/replace`, {
        method: 'POST',
        body: { code, snapshotItemId: id },
      });
      if (r.state === 'OK')
        setItems((list) => (list.some((i) => i.id === r.item.id) ? list : [...list, r.item]));
    } catch {
      /* ohne Ersatzfrage weiter */
    }
  };

  const setRating = (id: string, value: number | null | undefined) => {
    if (replacements && value === null && draft.ratings[id] !== null) void requestReplacement(id);
    setDraft((d) => {
      const ratings = { ...d.ratings };
      if (value === undefined) delete ratings[id];
      else ratings[id] = value;
      return { ...d, ratings };
    });
    setMissing((m) => {
      if (!m.has(id)) return m;
      const n = new Set(m);
      n.delete(id);
      return n;
    });
  };
  const setComment = (id: string, text: string) =>
    setDraft((d) => ({ ...d, comments: { ...d.comments, [id]: text } }));

  const focusFirst = (ids: Set<string>) => {
    const first = items.find((i) => ids.has(i.id));
    if (first)
      cardRefs.current.get(first.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const notRated = new Set(
      items.filter((i) => draft.ratings[i.id] === undefined).map((i) => i.id),
    );
    if (notRated.size > 0) {
      setMissing(notRated);
      setError(
        notRated.size === 1
          ? t('Bitte bewerten Sie noch eine Frage.')
          : t('Bitte bewerten Sie noch {n} Fragen.', { n: notRated.size }),
      );
      focusFirst(notRated);
      return;
    }
    setBusy(true);
    try {
      const answers = items.map((i) => ({
        snapshotItemId: i.id,
        rating: draft.ratings[i.id] ?? null,
        ...(draft.comments[i.id]?.trim() ? { comment: draft.comments[i.id]!.trim() } : {}),
      }));
      const r = await apiFetch<SubmitResult>(`/public/survey/${token}/submit`, {
        method: 'POST',
        body: { code, answers },
      });
      if (r.state === 'SUBMITTED') {
        clearDraft(campaignId);
        onDone();
      } else {
        if (r.state === 'ALREADY_PARTICIPATED') clearDraft(campaignId);
        onState(r.state);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MISSING_RATINGS') {
        const ids = new Set(err.fieldErrors.missing ?? []);
        setMissing(ids);
        setError(err.message);
        focusFirst(ids);
      } else if (err instanceof ApiError && err.code === 'VALIDATION') {
        // Feldpfade wie „answers.3.rating“ einer Frage zuordnen (8.4)
        const ids = new Set(
          Object.keys(err.fieldErrors)
            .map((k) => /^answers\.(\d+)\./.exec(k)?.[1])
            .filter((x): x is string => x !== undefined)
            .map((idx) => items[Number(idx)]?.id)
            .filter((x): x is string => !!x),
        );
        setInvalid(ids);
        setError(
          t('Bitte prüfen Sie die markierten Fragen: zulässig sind Werte von 0,00 bis 5,00.'),
        );
        focusFirst(ids);
      } else if (err instanceof ApiError && err.code === 'SESSION_MISSING') {
        await onReload();
      } else if (err instanceof ApiError && err.code === 'INVALID_LINK') {
        setError(
          t('Dieser Umfrage-Link ist nicht mehr gültig. Ihre Eingaben bleiben gespeichert.'),
        );
      } else {
        setError(t('Die Antworten konnten nicht gesendet werden. Bitte versuchen Sie es erneut.'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <section className="survey-intro">
        <span className="eyebrow">{t('Umfrage')}</span>
        <h1>{title}</h1>
        <p>
          {tx(
            'Wie stark werden unsere Werte im Alltag gelebt? Bewerten Sie jede Aussage auf der Skala von {low} bis {high}. Zwischenwerte sind möglich. Passt eine Aussage nicht zu Ihrer Situation, wählen Sie {na}.',
            {
              low: <strong>{t('0 – trifft überhaupt nicht zu')}</strong>,
              high: <strong>{t('5 – trifft voll zu')}</strong>,
              na: <strong>{t('Betrifft mich nicht')}</strong>,
            },
          )}
          {replacements && ` ${t('Sie erhalten dann nach Möglichkeit eine andere Frage dazu.')}`}
        </p>
        <p className="survey-selection">
          {baseCount < poolSize ? (
            <>
              {tx(
                'Sie erhalten eine {selection} der {pool} verfügbaren Fragen – ausgewogen über alle Werte und Perspektiven. Andere Teilnehmende erhalten eine andere Auswahl.',
                {
                  selection: <strong>{t('zufällige Auswahl von {n}', { n: baseCount })}</strong>,
                  pool: poolSize,
                },
              )}
            </>
          ) : (
            <>
              {tx('Sie beantworten alle {n} dieser Umfrage.', {
                n: <strong>{t('{n} Fragen', { n: baseCount })}</strong>,
              })}
            </>
          )}
        </p>
        <p className="muted small">
          {t(
            'Die Umfrage ist anonym: Es werden weder Name noch E-Mail- oder IP-Adresse gespeichert. Ihr Zwischenstand bleibt nur in diesem Browser, bis Sie absenden.',
          )}
        </p>
      </section>

      <div className="survey-progress" aria-live="polite">
        <div className="survey-progress-bar">
          <span style={{ width: `${(rated / items.length) * 100}%` }} />
        </div>
        <span className="small">
          {t('{rated} von {total} beantwortet', { rated, total: items.length })}
        </span>
      </div>

      <ol className="survey-items">
        {items.map((item, idx) => (
          <li
            key={item.id}
            ref={(el) => {
              if (el) cardRefs.current.set(item.id, el);
            }}
            className={`survey-item panel${missing.has(item.id) || invalid.has(item.id) ? ' survey-item-missing' : ''}`}
          >
            <div className="survey-item-head">
              <span className="survey-item-no">{idx + 1}</span>
              <span className={`badge persp-${item.perspective}`}>
                {t(PERSPECTIVE_CONTEXT[item.perspective])}
              </span>
              <span className="badge">{t(ITEM_TYPE_LABELS[item.itemType])}</span>
              {item.extra && <span className="badge badge-extra">{t('Zusatzfrage')}</span>}
            </div>
            {item.extra && (
              <p className="muted small survey-extra-note">
                {t(
                  'Zusätzliche Frage, weil Sie bei einer anderen Aussage „Betrifft mich nicht“ gewählt haben.',
                )}
              </p>
            )}
            <p className="survey-item-text" id={`q-${item.id}`}>
              {loc(item.text, item.translations, 'text')}
            </p>
            <RatingSlider
              labelledBy={`q-${item.id}`}
              value={draft.ratings[item.id]}
              onChange={(v) => setRating(item.id, v)}
            />
            {missing.has(item.id) && (
              <p className="field-error">
                {t('Bitte bewerten Sie diese Aussage oder wählen Sie „Betrifft mich nicht“.')}
              </p>
            )}
            {invalid.has(item.id) && (
              <p className="field-error">{t('Zulässig sind Werte von 0,00 bis 5,00.')}</p>
            )}
            <CommentField
              value={draft.comments[item.id] ?? ''}
              onChange={(text) => setComment(item.id, text)}
            />
          </li>
        ))}
      </ol>

      <div className="survey-submit panel">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? t('Senden …') : t('Antworten absenden')}
        </button>
        <p className="muted small">{t('Nach dem Absenden sind keine Änderungen mehr möglich.')}</p>
      </div>
    </form>
  );
}

/**
 * Stufenloser Schieberegler 0,00–5,00 ohne vorausgewählten Wert (8.2, 8.15, 8.16): Erst die
 * aktive Bedienung (Maus, Touch oder Tastatur) setzt einen Wert; der Wert wird mit zwei
 * Nachkommastellen angezeigt. Daneben die Antwort „Betrifft mich nicht“ (15.1): Sie ersetzt
 * die Bewertung; wer den Regler danach bewegt, bewertet wieder.
 */
function RatingSlider({
  value,
  onChange,
  labelledBy,
}: {
  value: number | null | undefined;
  onChange: (v: number | null | undefined) => void;
  labelledBy: string;
}) {
  const t = useT();
  const notApplicable = value === null;
  const touched = typeof value === 'number';
  const commit = (raw: string) => onChange(Math.round(Number(raw) * 100) / 100);
  return (
    <div
      className={`rating${touched ? '' : ' rating-untouched'}${notApplicable ? ' rating-na' : ''}`}
    >
      <div className="rating-row">
        <input
          type="range"
          min={RATING_MIN}
          max={RATING_MAX}
          step={0.01}
          value={value ?? (RATING_MIN + RATING_MAX) / 2}
          aria-labelledby={labelledBy}
          aria-valuetext={
            touched
              ? value.toFixed(2)
              : notApplicable
                ? t('Betrifft mich nicht')
                : t('noch nicht bewertet')
          }
          onChange={(e) => commit(e.target.value)}
          // Ein Klick genau auf die Mitte löst kein change-Ereignis aus – trotzdem als Bewertung zählen
          onPointerUp={(e) => !touched && commit(e.currentTarget.value)}
          onKeyUp={(e) => !touched && e.key.startsWith('Arrow') && commit(e.currentTarget.value)}
        />
        <output className="rating-value" aria-hidden="true">
          {touched ? value.toFixed(2) : '–'}
        </output>
      </div>
      <div className="rating-scale" aria-hidden="true">
        <span>{t('0 · trifft überhaupt nicht zu')}</span>
        <span>{t('5 · trifft voll zu')}</span>
      </div>
      <button
        type="button"
        className="rating-na-toggle"
        aria-pressed={notApplicable}
        onClick={() => onChange(notApplicable ? undefined : null)}
      >
        {t('Betrifft mich nicht')}
      </button>
    </div>
  );
}

/** Optionaler Kommentar bis 1000 Zeichen mit Hinweis zur Anonymität (8.3). */
function CommentField({ value, onChange }: { value: string; onChange: (t: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(value !== '');
  if (!open) {
    return (
      <button type="button" className="link-button" onClick={() => setOpen(true)}>
        {t('+ Kommentar hinzufügen (optional)')}
      </button>
    );
  }
  return (
    <label className="survey-comment">
      {t('Kommentar (optional)')}
      <textarea
        value={value}
        maxLength={1000}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="muted small">
        {t('Bitte keine Namen oder Angaben, an denen Sie oder andere Personen erkennbar sind.')} ·{' '}
        {value.length}/1000
      </span>
    </label>
  );
}
