import {
  CAMPAIGN_STATUS_LABELS,
  drawBalanced,
  expectedAnswersPerItem,
  suggestPoolSize,
  ITEM_TYPE_LABELS,
  ITEM_TYPES,
  PERSPECTIVE_LABELS,
  PERSPECTIVES,
  SELECTION_MODE_LABELS,
  SELECTION_MODES,
  type ItemType,
  type Perspective,
  type SelectionMode,
} from '@kb/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IconButton } from '../Icons';
import { ApiError, apiFetch } from '../lib/api';
import { formatDate } from './CampaignsPage';
import type { CampaignDetail, Item, Value } from './types';
import { FieldError, firstError } from './ValuesPage';
import { intlLocale, loc, t, tx, useT } from '../i18n';

interface AssignmentLike {
  valueId: string;
  valueName: string;
  weight: number;
}
interface PoolEntry {
  id: string;
  text: string;
  itemType: ItemType;
  perspective: Perspective;
  assignments: AssignmentLike[];
}

/** Detailseite einer Kampagne: Einstellungen, Pool, Abdeckung, Aktivierung (Anforderung 6). */
export function CampaignDetailPage() {
  const t = useT();
  const { id = '' } = useParams();
  const campaign = useQuery({
    queryKey: ['campaign', id],
    queryFn: () => apiFetch<CampaignDetail>(`/admin/campaigns/${id}`),
  });

  if (campaign.isLoading) return <p className="muted">{t('Laden …')}</p>;
  if (campaign.error || !campaign.data) {
    return <p className="error">{firstError(campaign.error)}</p>;
  }
  const c = campaign.data;
  const draft = c.status === 'ENTWURF';

  return (
    <section>
      <p className="small">
        <Link to="/admin/kampagnen">{t('← Alle Kampagnen')}</Link>
      </p>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{t('Kampagne')}</span>
          <h1>{c.title}</h1>
          <p className="muted">
            {formatDate(c.startDate)} – {formatDate(c.endDate)} ·{' '}
            <span className={`badge campaign-${c.status}`}>
              {t(CAMPAIGN_STATUS_LABELS[c.status])}
            </span>
          </p>
        </div>
        {!draft && (
          <Link className="button" to={`/admin/kampagnen/${c.id}/auswertung`}>
            {c.status === 'AKTIV' ? t('Zwischenauswertung') : t('Auswertung')}
          </Link>
        )}
        {draft && <DeleteDraft campaign={c} />}
      </div>
      {draft ? <DraftEditor campaign={c} /> : <FrozenCampaign campaign={c} />}
    </section>
  );
}

function DeleteDraft({ campaign }: { campaign: CampaignDetail }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => apiFetch<void>(`/admin/campaigns/${campaign.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['campaigns'] });
      navigate('/admin/kampagnen');
    },
  });
  return (
    <IconButton
      icon="delete"
      label={t('Entwurf löschen')}
      onClick={() => {
        if (confirm(t('Entwurf „{title}" wirklich löschen?', { title: campaign.title })))
          remove.mutate();
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Entwurf: Einstellungen, Pool und Aktivierung
// ---------------------------------------------------------------------------

function DraftEditor({ campaign }: { campaign: CampaignDetail }) {
  const approved = useQuery({
    queryKey: ['items', '', 'FREIGEGEBEN'],
    queryFn: () => apiFetch<Item[]>('/admin/items?status=FREIGEGEBEN'),
  });
  const savedIds = useMemo(() => campaign.items.map((i) => i.id), [campaign.items]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(savedIds));
  useEffect(() => setSelected(new Set(savedIds)), [savedIds]);
  const dirty =
    selected.size !== savedIds.length || savedIds.some((savedId) => !selected.has(savedId));

  // Für die Abdeckung zählen die ausgewählten Fragen (auch noch nicht gespeicherte).
  const byId = new Map<string, PoolEntry>();
  for (const i of campaign.items) byId.set(i.id, i);
  for (const i of approved.data ?? []) byId.set(i.id, i);
  const selectedEntries = [...selected].map((sid) => byId.get(sid)).filter(Boolean) as PoolEntry[];

  // Pool-Vorschlag übernehmen (16.3): ausgewogen nach Hauptwert, Perspektive, Fokussatz und Art
  const applySuggestion = (size: number) => {
    const chosen = drawBalanced(approved.data ?? [], size, [
      primaryValueId,
      (i) => i.perspective,
      (i) => i.focusSentence?.id ?? '',
      (i) => i.itemType,
    ]);
    setSelected(new Set(chosen.map((i) => i.id)));
  };

  return (
    <>
      <SettingsForm
        campaign={campaign}
        poolSize={selected.size}
        available={approved.data ?? []}
        onApplySuggestion={applySuggestion}
      />
      <Coverage entries={selectedEntries} />
      <PoolPicker
        campaign={campaign}
        items={approved.data ?? []}
        loading={approved.isLoading}
        selected={selected}
        setSelected={setSelected}
        dirty={dirty}
      />
      <Activation campaign={campaign} dirty={dirty} />
    </>
  );
}

/** Wert mit der höchsten Gewichtung – wie bei der Ziehung in der Umfrage (8.18). */
const primaryValueId = (i: PoolEntry) =>
  [...i.assignments].sort((a, b) => b.weight - a.weight || a.valueId.localeCompare(b.valueId))[0]
    ?.valueId ?? '';

const fmt1 = (n: number) =>
  new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(n);

function SettingsForm({
  campaign,
  poolSize,
  available,
  onApplySuggestion,
}: {
  campaign: CampaignDetail;
  poolSize: number;
  available: Item[];
  onApplySuggestion: (size: number) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [title, setTitle] = useState(campaign.title);
  const [startDate, setStartDate] = useState(campaign.startDate);
  const [endDate, setEndDate] = useState(campaign.endDate);
  const [perPerson, setPerPerson] = useState(campaign.itemsPerParticipant?.toString() ?? '');
  const [threshold, setThreshold] = useState(String(campaign.anonymityThreshold));
  const [participants, setParticipants] = useState(campaign.expectedParticipants?.toString() ?? '');
  const [mode, setMode] = useState<SelectionMode>(campaign.selectionMode);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      apiFetch<CampaignDetail>(`/admin/campaigns/${campaign.id}`, {
        method: 'PUT',
        body: {
          title,
          startDate,
          endDate,
          itemsPerParticipant: perPerson === '' ? null : Number(perPerson),
          anonymityThreshold: Number(threshold),
          expectedParticipants: participants === '' ? null : Number(participants),
          selectionMode: mode,
        },
      }),
    onSuccess: (c) => {
      qc.setQueryData(['campaign', campaign.id], c);
      void qc.invalidateQueries({ queryKey: ['campaigns'] });
      setSaved(true);
    },
  });
  const err = save.error instanceof ApiError ? save.error : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    save.mutate();
  };

  return (
    <form className="form panel" onSubmit={submit} onChange={() => setSaved(false)}>
      <h2>{t('Einstellungen')}</h2>
      <label>
        {t('Titel')}
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        <FieldError errors={err?.fieldErrors.title} />
      </label>
      <div className="row">
        <label>
          {t('Startdatum')}
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label>
          {t('Enddatum')}
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <FieldError errors={err?.fieldErrors.endDate} />
        </label>
      </div>
      <fieldset className="mode-choice">
        <legend>{t('Auswahl der Fragen')}</legend>
        {SELECTION_MODES.map((m) => (
          <label key={m} className="check">
            <input
              type="radio"
              name="selectionMode"
              checked={mode === m}
              onChange={() => setMode(m)}
            />
            <span>
              <strong>{t(SELECTION_MODE_LABELS[m])}</strong>
              <span className="hint">
                {m === 'ALLE'
                  ? t(
                      'Empfohlen. Alle beantworten dieselben Fragen in zufälliger Reihenfolge – die Ergebnisse sind am besten vergleichbar, auch in kleinen Gruppen.',
                    )
                  : t(
                      'Für grosse Gruppen: Jede Person erhält eine zufällige, ausgewogene Auswahl. So deckt eine Kampagne mehr Fragen ab, ohne länger zu werden.',
                    )}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="row">
        {mode === 'ZUFALL' && (
          <label>
            {t('Fragen je Person')}
            <input
              type="number"
              min={1}
              max={Math.max(poolSize, 1)}
              value={perPerson}
              onChange={(e) => setPerPerson(e.target.value)}
            />
            <span className="hint">
              {t(
                'Jede Person erhält zufällig so viele Fragen aus dem Pool (1 bis {max}). Empfehlung: 25–35, rund 10 Minuten.',
                { max: poolSize || '…' },
              )}
            </span>
            <FieldError errors={err?.fieldErrors.itemsPerParticipant} />
          </label>
        )}
        <label>
          {t('Anonymitätsschwelle')}
          <input
            type="number"
            min={3}
            max={100}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
          <span className="hint">
            {t('Ergebnisse erscheinen erst ab so vielen Antworten (3–100, Vorgabe 5).')}
          </span>
          <FieldError errors={err?.fieldErrors.anonymityThreshold} />
        </label>
      </div>
      {mode === 'ZUFALL' ? (
        <>
          <div className="row">
            <label>
              {t('Erwartete Teilnehmende')}
              <input
                type="number"
                min={1}
                max={100000}
                value={participants}
                onChange={(e) => setParticipants(e.target.value)}
              />
              <span className="hint">
                {t('Optional. Grundlage für den Vorschlag zur Poolgrösse.')}
              </span>
              <FieldError errors={err?.fieldErrors.expectedParticipants} />
            </label>
          </div>
          <PoolSuggestionBox
            participants={Number(participants) || 0}
            perPerson={Number(perPerson) || 0}
            threshold={Number(threshold) || 0}
            poolSize={poolSize}
            available={available}
            onApply={onApplySuggestion}
          />
        </>
      ) : (
        <FixedSetBox poolSize={poolSize} available={available} onApply={onApplySuggestion} />
      )}
      {err && Object.keys(err.fieldErrors).length === 0 && <p className="error">{err.message}</p>}
      {saved && <p className="info">{t('Einstellungen gespeichert.')}</p>}
      <div className="actions">
        <button type="submit" disabled={save.isPending}>
          {t('Einstellungen speichern')}
        </button>
      </div>
    </form>
  );
}

/**
 * Fester Fragensatz (6.31, 16.8): Alle beantworten den ganzen Pool. Vorgeschlagen werden drei
 * Fragen je Kombination aus Wert und Perspektive (36 Fragen ≈ 10 Minuten).
 */
function FixedSetBox({
  poolSize,
  available,
  onApply,
}: {
  poolSize: number;
  available: Item[];
  onApply: (size: number) => void;
}) {
  const t = useT();
  const cells = new Set(available.map((i) => `${primaryValueId(i)}|${i.perspective}`)).size;
  const recommended = Math.min(available.length, cells * 3);
  const [size, setSize] = useState('');
  const n = Number(size) || recommended;
  return (
    <div className="pool-suggestion">
      <h3>{t('Fragensatz')}</h3>
      <p>
        {tx('Jede Person beantwortet alle {n} des Pools.', {
          n: <strong>{t('{n} Fragen', { n: poolSize })}</strong>,
        })}
      </p>
      <p className="muted small">
        {t('Empfehlung: {n} Fragen – drei je Wert und Perspektive, rund {min} Minuten.', {
          n: recommended,
          // rund 17 Sekunden je Frage (36 Fragen ≈ 10 Minuten)
          min: Math.max(1, Math.round((recommended * 17) / 60)),
        })}
      </p>
      {available.length > 0 && (
        <div className="actions">
          <input
            type="number"
            className="input-narrow"
            min={1}
            max={available.length}
            value={size}
            placeholder={String(recommended)}
            aria-label={t('Anzahl Fragen')}
            onChange={(e) => setSize(e.target.value)}
          />
          <button type="button" className="secondary" onClick={() => onApply(n)}>
            {t('Ausgewogen auswählen ({n} Fragen)', { n })}
          </button>
          <span className="muted small">
            {t(
              'Wählt ausgewogen nach Wert, Perspektive, Fokussatz und Art. Danach „Pool speichern“.',
            )}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Vorschlag zur Poolgrösse (16.1–16.3): Bei kleinen Gruppen beantwortet sonst jede Frage nur
 * eine Handvoll Personen, und die Ergebnisse hängen stark von der Zufallsauswahl ab.
 */
function PoolSuggestionBox({
  participants,
  perPerson,
  threshold,
  poolSize,
  available,
  onApply,
}: {
  participants: number;
  perPerson: number;
  threshold: number;
  poolSize: number;
  available: Item[];
  onApply: (size: number) => void;
}) {
  const t = useT();
  const cells = new Set(available.map((i) => `${primaryValueId(i)}|${i.perspective}`)).size;
  if (!participants || !perPerson || !threshold) {
    return (
      <div className="pool-suggestion">
        <h3>{t('Vorschlag zur Poolgrösse')}</h3>
        <p className="muted small">
          {t(
            'Geben Sie Fragen je Person und erwartete Teilnehmende an, um einen Vorschlag zu erhalten.',
          )}
        </p>
      </div>
    );
  }
  const s = suggestPoolSize({
    participants,
    perPerson,
    threshold,
    available: available.length,
    cells,
  });
  const current = expectedAnswersPerItem(participants, perPerson, poolSize);
  return (
    <div className="pool-suggestion">
      <h3>{t('Vorschlag zur Poolgrösse')}</h3>
      {s ? (
        <>
          <p>
            {tx('Empfohlen: {size} – jede Frage wird im Schnitt von {n} Personen beantwortet.', {
              size: <strong>{t('{n} Fragen', { n: s.size })}</strong>,
              n: fmt1(s.answersPerItem),
            })}
          </p>
          {s.limit === 'ALL' && (
            <p className="muted small">
              {t('Mit allen {n} freigegebenen Fragen erreicht jede Frage die Schwelle.', {
                n: available.length,
              })}
            </p>
          )}
          {s.limit === 'MIN_PER_PERSON' && (
            <p className="muted small">
              {t(
                'Bei so wenigen Teilnehmenden erreicht keine Poolgrösse {n} Antworten je Frage. Weniger Fragen je Person oder ein Pool so gross wie die Fragen je Person (alle erhalten dieselben Fragen) machen die Ergebnisse vergleichbarer.',
                { n: threshold },
              )}
            </p>
          )}
        </>
      ) : (
        <p className="muted small">{t('Es gibt noch keine freigegebenen Fragen.')}</p>
      )}
      {current !== null && (
        <p className={`small ${current < threshold ? 'warn-text' : 'muted'}`}>
          {t('Aktueller Pool: {pool} Fragen – im Schnitt {n} Antworten je Frage.', {
            pool: poolSize,
            n: fmt1(current),
          })}
        </p>
      )}
      <p className="muted small">
        {t(
          'Ergebnisse erscheinen je Wert und Perspektive. Ein kleinerer Pool macht sie vergleichbarer, weil jede Frage von mehr Personen beantwortet wird; die übrigen Fragen lassen sich in späteren Kampagnen einsetzen.',
        )}
      </p>
      {s && s.size !== poolSize && (
        <div className="actions">
          <button type="button" className="secondary" onClick={() => onApply(s.size)}>
            {t('Vorschlag übernehmen ({n} Fragen)', { n: s.size })}
          </button>
          <span className="muted small">
            {t(
              'Wählt ausgewogen nach Wert, Perspektive, Fokussatz und Art. Danach „Pool speichern“.',
            )}
          </span>
        </div>
      )}
    </div>
  );
}

/** Wie viele Fragen des Pools je Wert und Perspektive vorkommen (Gewichtung > 0 %). */
function Coverage({ entries }: { entries: PoolEntry[] }) {
  const t = useT();
  const values = new Map<string, string>();
  for (const e of entries)
    for (const a of e.assignments) if (a.weight > 0) values.set(a.valueId, a.valueName);
  const rows = [...values].sort((a, b) => a[1].localeCompare(b[1], 'de'));
  const count = (valueId: string, p: Perspective) =>
    entries.filter(
      (e) =>
        e.perspective === p && e.assignments.some((a) => a.valueId === valueId && a.weight > 0),
    ).length;

  return (
    <div className="panel coverage">
      <h2>{t('Abdeckung des Pools')}</h2>
      <p className="muted small">
        {t(
          'Anzahl Fragen je Unternehmenswert und Perspektive. Rot markierte Nullen bedeuten, dass zu dieser Kombination keine Ergebnisse entstehen können.',
        )}
      </p>
      {rows.length === 0 ? (
        <p className="muted">{t('Noch keine Fragen ausgewählt.')}</p>
      ) : (
        <table className="coverage-table">
          <thead>
            <tr>
              <th>{t('Unternehmenswert')}</th>
              {PERSPECTIVES.map((p) => (
                <th key={p}>
                  <span className={`badge persp-${p}`}>{t(PERSPECTIVE_LABELS[p])}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([vid, name]) => (
              <tr key={vid}>
                <th scope="row">{name}</th>
                {PERSPECTIVES.map((p) => {
                  const n = count(vid, p);
                  return (
                    <td key={p} className={n === 0 ? 'coverage-empty' : ''}>
                      {n}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function PoolPicker({
  campaign,
  items,
  loading,
  selected,
  setSelected,
  dirty,
}: {
  campaign: CampaignDetail;
  items: Item[];
  loading: boolean;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  dirty: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const values = useQuery({
    queryKey: ['values'],
    queryFn: () => apiFetch<Value[]>('/admin/values'),
  });
  const [valueId, setValueId] = useState('');
  const [perspective, setPerspective] = useState<Perspective | ''>('');
  const [itemType, setItemType] = useState<ItemType | ''>('');
  const shown = items.filter(
    (i) =>
      (!valueId || i.assignments.some((a) => a.valueId === valueId && a.weight > 0)) &&
      (!perspective || i.perspective === perspective) &&
      (!itemType || i.itemType === itemType),
  );
  const allShown = shown.length > 0 && shown.every((i) => selected.has(i.id));
  const save = useMutation({
    mutationFn: () =>
      apiFetch<CampaignDetail>(`/admin/campaigns/${campaign.id}/pool`, {
        method: 'PUT',
        body: { itemIds: [...selected] },
      }),
    onSuccess: (c) => {
      qc.setQueryData(['campaign', campaign.id], c);
      void qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
  });
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const setShown = (on: boolean) => {
    const next = new Set(selected);
    for (const i of shown) {
      if (on) next.add(i.id);
      else next.delete(i.id);
    }
    setSelected(next);
  };

  return (
    <div className="panel">
      <h2>{t('Fragen-Pool')}</h2>
      <p className="muted small">
        {t(
          'Nur freigegebene Fragen stehen zur Auswahl. Die Unternehmenswerte der Kampagne ergeben sich aus den gewählten Fragen.',
        )}
      </p>
      <div className="filters">
        <label>
          {t('Unternehmenswert')}
          <select value={valueId} onChange={(e) => setValueId(e.target.value)}>
            <option value="">{t('Alle')}</option>
            {values.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {loc(v.name, v.translations, 'name')}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Perspektive')}
          <select
            value={perspective}
            onChange={(e) => setPerspective(e.target.value as Perspective | '')}
          >
            <option value="">{t('Alle')}</option>
            {PERSPECTIVES.map((p) => (
              <option key={p} value={p}>
                {t(PERSPECTIVE_LABELS[p])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Art')}
          <select value={itemType} onChange={(e) => setItemType(e.target.value as ItemType | '')}>
            <option value="">{t('Alle')}</option>
            {ITEM_TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {t(ITEM_TYPE_LABELS[ty])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="bulk-row pool-bar">
        <label className="check">
          <input type="checkbox" checked={allShown} onChange={() => setShown(!allShown)} />

          {t('Alle angezeigten auswählen')}
        </label>
        <span className="muted small">
          {t('{shown} angezeigt · {pool} im Pool', { shown: shown.length, pool: selected.size })}
          {dirty && t(' · nicht gespeichert')}
        </span>
        <span className="spacer" />
        <button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? t('Speichern …') : t('Pool speichern')}
        </button>
      </div>
      {save.error && <p className="error">{firstError(save.error)}</p>}
      {loading && <p className="muted">{t('Laden …')}</p>}
      {!loading && items.length === 0 && (
        <p className="empty">
          {t('Es gibt noch keine freigegebenen Fragen. Fragen werden unter „Fragen“ freigegeben.')}
        </p>
      )}
      <ul className="pool-list">
        {shown.map((i) => (
          <li key={i.id} className={selected.has(i.id) ? 'pool-selected' : ''}>
            <label className="check">
              <input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i.id)} />
              <span>
                <span className="pool-text">{loc(i.text, i.translations, 'text')}</span>
                <span className="badges">
                  <span className={`badge persp-${i.perspective}`}>
                    {t(PERSPECTIVE_LABELS[i.perspective])}
                  </span>
                  <span className="badge">{t(ITEM_TYPE_LABELS[i.itemType])}</span>
                  <span className="muted small">
                    {i.assignments.map((a) => `${a.valueName} ${a.weight} %`).join(' · ')}
                  </span>
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Activation({ campaign, dirty }: { campaign: CampaignDetail; dirty: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const n = campaign.itemsPerParticipant;
  const checks = [
    { ok: campaign.poolSize > 0, text: t('Mindestens eine Frage im gespeicherten Pool') },
    ...(campaign.selectionMode === 'ZUFALL'
      ? [
          {
            ok: n !== null && n >= 1 && n <= campaign.poolSize,
            text: t('Fragen je Person festgelegt (1 bis {max})', { max: campaign.poolSize || '…' }),
          },
        ]
      : []),
    { ok: !dirty, text: t('Alle Änderungen am Pool gespeichert') },
  ];
  const ready = checks.every((c) => c.ok);
  const activate = useMutation({
    mutationFn: () =>
      apiFetch<CampaignDetail>(`/admin/campaigns/${campaign.id}/activate`, { method: 'POST' }),
    onSuccess: (c) => {
      qc.setQueryData(['campaign', campaign.id], c);
      void qc.invalidateQueries({ queryKey: ['campaigns'] });
      void qc.invalidateQueries({ queryKey: ['items'] });
    },
  });

  return (
    <div className="panel activation">
      <h2>{t('Aktivieren')}</h2>
      <p className="muted small">
        {t(
          'Mit der Aktivierung werden Fragen, Gewichtungen und Einstellungen eingefroren. Spätere Änderungen an Fragen wirken erst in neuen Kampagnen.',
        )}
      </p>
      <ul className="checklist">
        {checks.map((c) => (
          <li key={c.text} className={c.ok ? 'ok' : 'open'}>
            {c.text}
          </li>
        ))}
      </ul>
      {activate.error && <p className="error">{firstError(activate.error)}</p>}
      <button
        disabled={!ready || activate.isPending}
        onClick={() => {
          if (
            confirm(
              t(
                'Kampagne „{title}" mit {n} Fragen aktivieren? Pool und Einstellungen können danach nicht mehr geändert werden.',
                { title: campaign.title, n: campaign.poolSize },
              ),
            )
          )
            activate.mutate();
        }}
      >
        {t('Kampagne aktivieren')}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aktiv oder abgeschlossen: eingefrorener Snapshot
// ---------------------------------------------------------------------------

function FrozenCampaign({ campaign }: { campaign: CampaignDetail }) {
  const t = useT();
  const qc = useQueryClient();
  const close = useMutation({
    mutationFn: () =>
      apiFetch<CampaignDetail>(`/admin/campaigns/${campaign.id}/close`, { method: 'POST' }),
    onSuccess: (c) => {
      qc.setQueryData(['campaign', campaign.id], c);
      void qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
  });

  return (
    <>
      <div className="panel">
        <h2>{t('Übersicht')}</h2>
        <dl className="facts">
          <dt>{t('Fragen im Pool')}</dt>
          <dd>{campaign.poolSize}</dd>
          <dt>{t('Auswahl der Fragen')}</dt>
          <dd>{t(SELECTION_MODE_LABELS[campaign.selectionMode])}</dd>
          <dt>{t('Fragen je Person')}</dt>
          <dd>{campaign.itemsPerParticipant}</dd>
          <dt>{t('Anonymitätsschwelle')}</dt>
          <dd>{t('{n} Antworten', { n: campaign.anonymityThreshold })}</dd>
          {campaign.selectionMode === 'ZUFALL' &&
            campaign.expectedParticipants !== null &&
            campaign.itemsPerParticipant !== null && (
              <>
                <dt>{t('Erwartete Teilnehmende')}</dt>
                <dd>
                  {campaign.expectedParticipants}
                  {' · '}
                  {t('im Schnitt {n} Antworten je Frage', {
                    n: fmt1(
                      expectedAnswersPerItem(
                        campaign.expectedParticipants,
                        campaign.itemsPerParticipant,
                        campaign.poolSize,
                      ) ?? 0,
                    ),
                  })}
                </dd>
              </>
            )}
          <dt>{t('Aktiviert')}</dt>
          <dd>
            {campaign.activatedAt && new Date(campaign.activatedAt).toLocaleString(intlLocale())}
          </dd>
          {campaign.closedAt && (
            <>
              <dt>{t('Abgeschlossen')}</dt>
              <dd>{new Date(campaign.closedAt).toLocaleString(intlLocale())}</dd>
            </>
          )}
        </dl>
        {campaign.status === 'AKTIV' && (
          <>
            <p className="info">
              {t(
                'Die Kampagne läuft. Verteilen Sie den Umfrage-Link unten, zum Beispiel per E-Mail oder im Intranet.',
              )}
            </p>
            {close.error && <p className="error">{firstError(close.error)}</p>}
            <button
              className="dark"
              onClick={() => {
                if (
                  confirm(
                    t(
                      'Kampagne „{title}" abschliessen? Danach werden keine Antworten mehr angenommen.',
                      { title: campaign.title },
                    ),
                  )
                )
                  close.mutate();
              }}
            >
              {t('Kampagne abschliessen')}
            </button>
          </>
        )}
      </div>
      {campaign.status === 'AKTIV' && (
        <SurveyLinkPanel campaignId={campaign.id} threshold={campaign.anonymityThreshold} />
      )}
      <Coverage entries={campaign.items.filter((i) => !i.deactivatedAt)} />
      <div className="panel">
        <h2>{t('Eingefrorene Fragen')}</h2>
        <ul className="pool-list">
          {campaign.items.map((i) => (
            <li key={i.id}>
              <span className="pool-text">{i.text}</span>
              <span className="badges">
                <span className={`badge persp-${i.perspective}`}>
                  {t(PERSPECTIVE_LABELS[i.perspective])}
                </span>
                <span className="badge">{t(ITEM_TYPE_LABELS[i.itemType])}</span>
                <span className="muted small">
                  {i.assignments.map((a) => `${a.valueName} ${a.weight} %`).join(' · ')}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

interface CampaignGroup {
  id: string;
  name: string;
  link: { token: string; createdAt: string } | null;
  participations: number | null;
  belowThreshold: boolean;
}

/**
 * Umfrage-Links je Teilnehmerkreis: erzeugen, kopieren, ersetzen, deaktivieren, umbenennen
 * (Anforderung 7.2, 7.14–7.16, 17.1–17.4).
 */
function SurveyLinkPanel({ campaignId, threshold }: { campaignId: string; threshold: number }) {
  const t = useT();
  const qc = useQueryClient();
  const key = ['campaign-groups', campaignId];
  const base = `/admin/campaigns/${campaignId}/groups`;
  const groups = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<CampaignGroup[]>(base),
  });
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: (n: string) =>
      apiFetch<CampaignGroup[]>(base, { method: 'POST', body: JSON.stringify({ name: n }) }),
    onSuccess: (g) => {
      qc.setQueryData(key, g);
      setName('');
    },
  });
  const list = groups.data ?? [];
  const first = list.length === 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim() || (first ? t('Alle Teilnehmenden') : '');
    if (n) create.mutate(n);
  };

  return (
    <div className="panel">
      <h2>{t('Umfrage-Links')}</h2>
      <p className="muted small">
        {t(
          'Erzeugen Sie für jeden Teilnehmerkreis einen eigenen Link, zum Beispiel für interne und externe Mitarbeitende. In der Auswertung können Sie die Kreise dann getrennt oder gemeinsam betrachten. Wer einen Link hat, kann teilnehmen – verteilen Sie ihn nur an den vorgesehenen Personenkreis.',
        )}
      </p>
      {groups.isLoading && <p className="muted">{t('Laden …')}</p>}
      {list.map((g) => (
        <GroupLink
          key={g.id}
          group={g}
          base={`${base}/${g.id}`}
          threshold={threshold}
          onChange={(next) => qc.setQueryData(key, next)}
        />
      ))}
      {!groups.isLoading && (
        <form className="group-add" onSubmit={submit}>
          <label>
            {first ? t('Name des Teilnehmerkreises') : t('Weiterer Teilnehmerkreis')}
            <input
              value={name}
              maxLength={100}
              placeholder={first ? t('Alle Teilnehmenden') : t('z. B. Externe Mitarbeitende')}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button type="submit" disabled={create.isPending || (!first && !name.trim())}>
            {t('Link erzeugen')}
          </button>
        </form>
      )}
      {create.error && <p className="error">{firstError(create.error)}</p>}
      <details className="table-alt">
        <summary>{t('Wie zuverlässig ist der Schutz vor Mehrfachteilnahme?')}</summary>
        <p className="small">
          {t(
            'Der Browser merkt sich die Teilnahme (gespeicherter Code und Cookie). Das ist ein Best-Effort-Schutz: Mit einem privaten Fenster, einem anderen Browser oder Gerät oder nach dem Löschen der Browserdaten ist eine erneute Teilnahme möglich. Gespeichert wird nur ein anonymer Hash, nie Name, E-Mail- oder IP-Adresse.',
          )}
        </p>
        <p className="small">
          {t(
            'Wer mehrere Links derselben Kampagne im selben Browser öffnet, nimmt nur einmal teil – im Teilnehmerkreis des zuerst geöffneten Links.',
          )}
        </p>
      </details>
    </div>
  );
}

function GroupLink({
  group,
  base,
  threshold,
  onChange,
}: {
  group: CampaignGroup;
  base: string;
  threshold: number;
  onChange: (groups: CampaignGroup[]) => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(group.name);
  const done = (g: CampaignGroup[]) => {
    onChange(g);
    setCopied(false);
    setEditing(false);
  };
  const replace = useMutation({
    mutationFn: () => apiFetch<CampaignGroup[]>(`${base}/link`, { method: 'POST' }),
    onSuccess: done,
  });
  const revoke = useMutation({
    mutationFn: () => apiFetch<CampaignGroup[]>(`${base}/link`, { method: 'DELETE' }),
    onSuccess: done,
  });
  const rename = useMutation({
    mutationFn: () =>
      apiFetch<CampaignGroup[]>(base, { method: 'PUT', body: JSON.stringify({ name }) }),
    onSuccess: done,
  });
  const url = group.link ? `${window.location.origin}/umfrage/${group.link.token}` : null;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const busy = replace.isPending || revoke.isPending || rename.isPending;
  const error = replace.error ?? revoke.error ?? rename.error;

  return (
    <section className="group-link">
      {editing ? (
        <form
          className="link-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) rename.mutate();
          }}
        >
          <input
            value={name}
            maxLength={100}
            autoFocus
            aria-label={t('Name des Teilnehmerkreises')}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" disabled={busy || !name.trim()}>
            {t('Speichern')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setName(group.name);
              setEditing(false);
            }}
          >
            {t('Abbrechen')}
          </button>
        </form>
      ) : (
        <div className="group-head">
          <h3>{group.name}</h3>
          <span className="muted small">
            {group.belowThreshold
              ? t('Antworten: weniger als {n}', { n: threshold })
              : t('Antworten: {n}', { n: group.participations ?? 0 })}
          </span>
          <IconButton icon="edit" label={t('Umbenennen')} onClick={() => setEditing(true)} />
        </div>
      )}
      {url ? (
        <>
          <div className="link-row">
            <input
              className="link-field"
              value={url}
              readOnly
              aria-label={t('Umfrage-Link für {name}', { name: group.name })}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button type="button" onClick={copy}>
              {copied ? t('Kopiert') : t('Kopieren')}
            </button>
          </div>
          <div className="group-actions">
            <span className="muted small">
              {t('Erzeugt am {date}.', {
                date: new Date(group.link!.createdAt).toLocaleString(intlLocale()),
              })}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    t(
                      'Neuen Link erzeugen? Der bisherige Link funktioniert danach nicht mehr. Bereits abgegebene Antworten bleiben erhalten, und wer schon teilgenommen hat, kann auch über den neuen Link nicht erneut teilnehmen.',
                    ),
                  )
                )
                  replace.mutate();
              }}
            >
              {t('Neuen Link erzeugen')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    t(
                      'Link deaktivieren? Über diesen Link kann danach niemand mehr teilnehmen. Die Antworten des Teilnehmerkreises bleiben in der Auswertung.',
                    ),
                  )
                )
                  revoke.mutate();
              }}
            >
              {t('Link deaktivieren')}
            </button>
          </div>
        </>
      ) : (
        <div className="group-actions">
          <span className="muted small">{t('Der Link ist deaktiviert.')}</span>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => replace.mutate()}
          >
            {t('Neuen Link erzeugen')}
          </button>
        </div>
      )}
      {error && <p className="error">{firstError(error)}</p>}
    </section>
  );
}
