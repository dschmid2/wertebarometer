import {
  ITEM_STATUS_LABELS,
  ITEM_STATUSES,
  ITEM_TYPE_LABELS,
  ITEM_TYPES,
  PERSPECTIVE_LABELS,
  PERSPECTIVES,
  type ItemStatus,
  type ItemType,
  type Perspective,
} from '@kb/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconButton } from '../Icons';
import { ApiError, apiFetch } from '../lib/api';
import type { Item, Value } from './types';
import { FieldError, firstError } from './ValuesPage';
import { loc, t, tMessage, useT } from '../i18n';
import { TranslationFields } from './TranslationFields';

/** Fragen (fachlich: Items) verwalten, Freigabe-Workflow und Versionen (Anforderung 5). */
export function ItemsPage() {
  const t = useT();
  const [valueId, setValueId] = useState('');
  const [status, setStatus] = useState<ItemStatus | ''>('');
  const [perspective, setPerspective] = useState<Perspective | ''>('');
  const [itemType, setItemType] = useState<ItemType | ''>('');
  /** Fokussatz-Filter: ID, `none` für Fragen ohne Fokussatz oder leer für alle (14.5). */
  const [focus, setFocus] = useState('');
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const values = useQuery({
    queryKey: ['values'],
    queryFn: () => apiFetch<Value[]>('/admin/values'),
  });
  const params = new URLSearchParams({
    ...(valueId ? { valueId } : {}),
    ...(status ? { status } : {}),
  });
  const items = useQuery({
    queryKey: ['items', valueId, status],
    queryFn: () => apiFetch<Item[]>(`/admin/items?${params}`),
  });
  // Perspektive und Art werden im Browser gefiltert; Wert und Status serverseitig.
  const shown = useMemo(
    () =>
      (items.data ?? []).filter(
        (i) =>
          (!perspective || i.perspective === perspective) &&
          (!itemType || i.itemType === itemType) &&
          (!focus || (focus === 'none' ? !i.focusSentence : i.focusSentence?.id === focus)),
      ),
    [items.data, perspective, itemType, focus],
  );
  // Fokussätze zur Auswahl: die des gewählten Werts, sonst alle – gruppiert nach Wert.
  const focusValues = (values.data ?? []).filter(
    (v) => (!valueId || v.id === valueId) && v.focusSentences.length > 0,
  );
  // Bei geänderten Filtern beginnt die Auswahl neu, damit nichts Unsichtbares freigegeben wird.
  useEffect(() => setSelected(new Set()), [valueId, status, perspective, itemType, focus]);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{t('Umfrage')}</span>
          <h1>{t('Fragen')}</h1>
          <p className="muted">
            {t(
              'Aussagen und Szenarien aus der Sicht Selbst, Team, Vorgesetzter oder Leitung/GL – gewichtet den Unternehmenswerten zugeordnet. Nur freigegebene Fragen können in Kampagnen verwendet werden.',
            )}
          </p>
        </div>
        <button onClick={() => setEditing('new')} disabled={!values.data?.length}>
          {t('Neue Frage')}
        </button>
      </div>
      {values.data?.length === 0 && (
        <p className="empty">{t('Legen Sie zuerst Unternehmenswerte an.')}</p>
      )}
      <div className="filters">
        <label>
          {t('Unternehmenswert')}
          <select
            value={valueId}
            onChange={(e) => {
              setValueId(e.target.value);
              setFocus('');
            }}
          >
            <option value="">{t('Alle')}</option>
            {values.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {loc(v.name, v.translations, 'name')}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-wide">
          {t('Fokussatz')}
          <select value={focus} onChange={(e) => setFocus(e.target.value)}>
            <option value="">{t('Alle')}</option>
            <option value="none">{t('Ohne Fokussatz')}</option>
            {focusValues.map((v) => (
              <optgroup key={v.id} label={loc(v.name, v.translations, 'name')}>
                {v.focusSentences.map((f) => (
                  <option key={f.id} value={f.id}>
                    {loc(f.text, f.translations, 'text')}
                  </option>
                ))}
              </optgroup>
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
        <label>
          {t('Status')}
          <select value={status} onChange={(e) => setStatus(e.target.value as ItemStatus | '')}>
            <option value="">{t('Alle')}</option>
            {ITEM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(ITEM_STATUS_LABELS[s])}
              </option>
            ))}
          </select>
        </label>
      </div>
      {items.data && items.data.length > 0 && (
        <BulkApproveBar shown={shown} selected={selected} setSelected={setSelected} />
      )}
      {editing && values.data && (
        <ItemForm
          item={editing === 'new' ? null : editing}
          values={values.data}
          onDone={() => setEditing(null)}
        />
      )}
      {items.isLoading && <p className="muted">{t('Laden …')}</p>}
      {items.data && shown.length === 0 && <p className="empty">{t('Keine Fragen gefunden.')}</p>}
      <div className="cards">
        {shown.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            onEdit={() => setEditing(item)}
            selected={selected.has(item.id)}
            onToggle={() => toggle(item.id)}
          />
        ))}
      </div>
    </section>
  );
}

interface BulkResult {
  approved: string[];
  skipped: { id: string; reason: string }[];
}

/** Sammelfreigabe: Auswahl der angezeigten, noch nicht freigegebenen Fragen (5.13, 5.14). */
function BulkApproveBar({
  shown,
  selected,
  setSelected,
}: {
  shown: Item[];
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [result, setResult] = useState<BulkResult | null>(null);
  const selectable = shown.filter((i) => i.status !== 'FREIGEGEBEN');
  const allSelected = selectable.length > 0 && selectable.every((i) => selected.has(i.id));
  const approve = useMutation({
    mutationFn: () =>
      apiFetch<BulkResult>('/admin/items/bulk-approve', {
        method: 'POST',
        body: { ids: [...selected] },
      }),
    onSuccess: (r) => {
      setResult(r);
      setSelected(new Set());
      void qc.invalidateQueries({ queryKey: ['items'] });
    },
  });
  const textOf = (id: string) => shown.find((i) => i.id === id)?.text ?? id;

  return (
    <div className="bulk-bar">
      <div className="bulk-row">
        <label className="check">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={selectable.length === 0}
            onChange={() =>
              setSelected(allSelected ? new Set() : new Set(selectable.map((i) => i.id)))
            }
          />

          {t('Alle angezeigten auswählen')}
        </label>
        <span className="muted small">
          {t('{shown} angezeigt, davon {open} noch nicht freigegeben · {selected} ausgewählt', {
            shown: shown.length,
            open: selectable.length,
            selected: selected.size,
          })}
        </span>
        <span className="spacer" />
        <button
          disabled={selected.size === 0 || approve.isPending}
          onClick={() => {
            if (
              confirm(
                selected.size === 1
                  ? t(
                      '1 Frage freigeben? Freigegebene Fragen können in Kampagnen verwendet werden.',
                    )
                  : t(
                      '{n} Fragen freigeben? Freigegebene Fragen können in Kampagnen verwendet werden.',
                      { n: selected.size },
                    ),
              )
            ) {
              setResult(null);
              approve.mutate();
            }
          }}
        >
          {approve.isPending
            ? t('Freigeben …')
            : t('Auswahl freigeben ({n})', { n: selected.size })}
        </button>
      </div>
      {approve.error && <p className="error">{firstError(approve.error)}</p>}
      {result && (
        <div className="info" role="status">
          <strong>
            {result.approved.length === 1
              ? t('1 Frage freigegeben.')
              : t('{n} Fragen freigegeben.', { n: result.approved.length })}
          </strong>
          {result.skipped.length > 0 && (
            <>
              {' '}
              {t('{n} übersprungen:', { n: result.skipped.length })}
              <ul>
                {result.skipped.map((s) => (
                  <li key={s.id}>
                    „{textOf(s.id)}“ – {tMessage(s.reason)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ItemCard({
  item,
  onEdit,
  selected,
  onToggle,
}: {
  item: Item;
  onEdit: () => void;
  selected: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['items'] });
  const action = useMutation({
    mutationFn: async (kind: 'approve' | 'deactivate' | 'delete'): Promise<void> => {
      if (kind === 'delete') await apiFetch<void>(`/admin/items/${item.id}`, { method: 'DELETE' });
      else await apiFetch<Item>(`/admin/items/${item.id}/${kind}`, { method: 'POST' });
    },
    onSuccess: refresh,
  });

  return (
    <article className={`card ${selected ? 'card-selected' : ''}`}>
      <header className="card-header">
        <div className="badges">
          {item.status !== 'FREIGEGEBEN' && (
            <input
              type="checkbox"
              className="card-check"
              checked={selected}
              onChange={onToggle}
              aria-label={t('Frage für Sammelfreigabe auswählen: {text}', { text: item.text })}
            />
          )}
          <span className={`badge status-${item.status}`}>
            {t(ITEM_STATUS_LABELS[item.status])}
          </span>
          <span className={`badge persp-${item.perspective}`}>
            {t(PERSPECTIVE_LABELS[item.perspective])}
          </span>
          <span className="badge">{t(ITEM_TYPE_LABELS[item.itemType])}</span>
          <span className="badge muted">{t('Version {n}', { n: item.versionNumber })}</span>
          {item.used && (
            <span
              className="badge muted"
              title={t('In einer aktivierten Kampagne verwendet, unveränderlich')}
            >
              {t('verwendet')}
            </span>
          )}
        </div>
        <div className="actions">
          {item.status !== 'FREIGEGEBEN' && (
            <button className="small" onClick={() => action.mutate('approve')}>
              {t('Freigeben')}
            </button>
          )}
          {item.status === 'FREIGEGEBEN' && (
            <button className="secondary small" onClick={() => action.mutate('deactivate')}>
              {t('Deaktivieren')}
            </button>
          )}
          <IconButton
            icon="edit"
            label={item.used ? t('Neue Version anlegen') : t('Frage bearbeiten')}
            onClick={onEdit}
          />
          {!item.used && (
            <IconButton
              icon="delete"
              label={t('Frage löschen')}
              onClick={() => {
                if (confirm(t('Frage wirklich löschen?'))) action.mutate('delete');
              }}
            />
          )}
        </div>
      </header>
      <p className="item-text">{loc(item.text, item.translations, 'text')}</p>
      {item.focusSentence ? (
        <p className="item-focus">
          <span className="item-focus-label">{t('Fokussatz')}</span> {item.focusSentence.text}
        </p>
      ) : (
        <p className="item-focus item-focus-missing">{t('Kein Fokussatz zugeordnet')}</p>
      )}
      <p className="muted small">
        {item.assignments.map((a) => `${a.valueName} ${a.weight} %`).join(' · ') ||
          t('Keine Werte-Zuordnung')}
      </p>
      {action.error && <p className="error">{firstError(action.error)}</p>}
    </article>
  );
}

interface AssignmentDraft {
  valueId: string;
  weight: string;
}

function ItemForm({
  item,
  values,
  onDone,
}: {
  item: Item | null;
  values: Value[];
  onDone: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [text, setText] = useState(item?.text ?? '');
  const [translations, setTranslations] = useState(item?.translations ?? {});
  const [itemType, setItemType] = useState<ItemType>(item?.itemType ?? 'FRAGE');
  const [perspective, setPerspective] = useState<Perspective>(item?.perspective ?? 'SELBST');
  const [assignments, setAssignments] = useState<AssignmentDraft[]>(
    item?.assignments.map((a) => ({ valueId: a.valueId, weight: String(a.weight) })) ?? [
      { valueId: values[0]?.id ?? '', weight: '100' },
    ],
  );
  const [focusSentenceId, setFocusSentenceId] = useState(item?.focusSentence?.id ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  // Zur Wahl stehen die Fokussätze der Werte, denen die Frage mit > 0 % zugeordnet ist (14.2).
  const focusChoices = values.filter((v) =>
    assignments.some((a) => a.valueId === v.id && Number(a.weight) > 0),
  );
  const focusValid =
    !focusSentenceId ||
    focusChoices.some((v) => v.focusSentences.some((f) => f.id === focusSentenceId));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        text,
        translations,
        itemType,
        perspective,
        assignments: assignments.map((a) => ({ valueId: a.valueId, weight: Number(a.weight) })),
        focusSentenceId: focusSentenceId || null,
      };
      return item
        ? apiFetch<Item & { newVersion: boolean }>(`/admin/items/${item.id}`, {
            method: 'PUT',
            body,
          })
        : apiFetch<Item>('/admin/items', { method: 'POST', body });
    },
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['items'] });
      if ('newVersion' in saved && saved.newVersion) {
        setNotice(
          t(
            'Gespeichert als neue Version {n} im Status „zur Prüfung". Die verwendete Version bleibt unverändert.',
            { n: saved.versionNumber },
          ),
        );
        setTimeout(onDone, 2500);
      } else onDone();
    },
  });
  const err = save.error instanceof ApiError ? save.error : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const update = (i: number, patch: Partial<AssignmentDraft>) =>
    setAssignments((list) => list.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  return (
    <form className="form panel" onSubmit={submit}>
      <h2>
        {item ? (item.used ? t('Neue Version anlegen') : t('Frage bearbeiten')) : t('Neue Frage')}
      </h2>
      {item?.used && (
        <p className="info">
          {t(
            'Diese Version der Frage wurde in einer Kampagne verwendet und ist unveränderlich. Beim Speichern entsteht eine neue Version im Status „zur Prüfung".',
          )}
        </p>
      )}
      <label>
        {t('Fragetext (1–500 Zeichen)')}
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3} />
        <FieldError errors={err?.fieldErrors.text} />
      </label>
      <TranslationFields
        fields={[{ key: 'text', label: 'Fragetext', maxLength: 500, multiline: true }]}
        value={translations}
        onChange={setTranslations}
      />
      <div className="row">
        <label>
          {t('Perspektive')}
          <select
            value={perspective}
            onChange={(e) => setPerspective(e.target.value as Perspective)}
          >
            {PERSPECTIVES.map((p) => (
              <option key={p} value={p}>
                {t(PERSPECTIVE_LABELS[p])}
              </option>
            ))}
          </select>
          <span className="hint">{t('Die Formulierung sollte die Perspektive ausdrücken.')}</span>
        </label>
        <label>
          {t('Art')}
          <select value={itemType} onChange={(e) => setItemType(e.target.value as ItemType)}>
            {ITEM_TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {t(ITEM_TYPE_LABELS[ty])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset>
        <legend>{t('Werte-Zuordnungen (Gewichtung 0–100 %, mindestens eine > 0 %)')}</legend>
        {assignments.map((a, i) => (
          <div className="inline-form" key={i}>
            <select value={a.valueId} onChange={(e) => update(i, { valueId: e.target.value })}>
              {values.map((v) => (
                <option key={v.id} value={v.id}>
                  {loc(v.name, v.translations, 'name')}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={a.weight}
              onChange={(e) => update(i, { weight: e.target.value })}
              aria-label={t('Gewichtung in Prozent')}
            />
            <span>%</span>
            <IconButton
              icon="delete"
              label={t('Zuordnung entfernen')}
              onClick={() => setAssignments((l) => l.filter((_, idx) => idx !== i))}
            />
          </div>
        ))}
        <button
          type="button"
          className="link"
          onClick={() =>
            setAssignments((l) => [
              ...l,
              {
                valueId:
                  values.find((v) => !l.some((x) => x.valueId === v.id))?.id ?? values[0]!.id,
                weight: '50',
              },
            ])
          }
        >
          {t('+ Zuordnung hinzufügen')}
        </button>
        <FieldError
          errors={
            err?.fieldErrors.assignments ??
            Object.entries(err?.fieldErrors ?? {}).find(([k]) => k.startsWith('assignments.'))?.[1]
          }
        />
      </fieldset>
      <label>
        {t('Fokussatz')}
        <select value={focusSentenceId} onChange={(e) => setFocusSentenceId(e.target.value)}>
          <option value="">{t('– kein Fokussatz –')}</option>
          {focusChoices.map((v) => (
            <optgroup key={v.id} label={loc(v.name, v.translations, 'name')}>
              {v.focusSentences.map((f) => (
                <option key={f.id} value={f.id}>
                  {loc(f.text, f.translations, 'text')}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="hint">
          {t(
            'Der Fokussatz, auf den die Frage zielt. Zur Wahl stehen die Fokussätze der zugeordneten Werte.',
          )}
        </span>
        {!focusValid && (
          <span className="field-error">
            {t(
              'Der Fokussatz muss zu einem Unternehmenswert gehören, dem die Frage mit mehr als 0 % zugeordnet ist.',
            )}
          </span>
        )}
        <FieldError errors={err?.fieldErrors.focusSentenceId} />
      </label>
      {err && Object.keys(err.fieldErrors).length === 0 && <p className="error">{err.message}</p>}
      {notice && <p className="info">{notice}</p>}
      <div className="actions">
        <button type="submit" disabled={save.isPending}>
          {t('Speichern')}
        </button>
        <button type="button" className="secondary" onClick={onDone}>
          {t('Abbrechen')}
        </button>
      </div>
    </form>
  );
}
