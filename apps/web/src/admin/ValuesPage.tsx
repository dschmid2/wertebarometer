import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ITEM_TYPE_LABELS, PERSPECTIVE_LABELS } from '@kb/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { IconButton } from '../Icons';
import { ApiError, apiFetch } from '../lib/api';
import type { FocusSentence, Item, Value } from './types';
import { loc, useT } from '../i18n';
import { TranslationFields } from './TranslationFields';

/** Unternehmenswerte und Fokussätze (Anforderung 2). */
export function ValuesPage() {
  const t = useT();
  const values = useQuery({
    queryKey: ['values'],
    queryFn: () => apiFetch<Value[]>('/admin/values'),
  });
  const [editing, setEditing] = useState<Value | 'new' | null>(null);
  // Alle Fragen, um je Fokussatz zu zeigen, welche Fragen auf ihm basieren (14.6).
  const items = useQuery({
    queryKey: ['items', '', ''],
    queryFn: () => apiFetch<Item[]>('/admin/items?'),
  });
  const byFocus = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of items.data ?? []) {
      if (!item.focusSentence) continue;
      const list = map.get(item.focusSentence.id) ?? [];
      list.push(item);
      map.set(item.focusSentence.id, list);
    }
    return map;
  }, [items.data]);

  return (
    <section>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{t('Grundlage')}</span>
          <h1>{t('Unternehmenswerte')}</h1>
          <p className="muted">
            {t(
              'Name, Beschreibung und Fokussätze beschreiben, wie sich ein gelebter Wert im Daily Business zeigt. Sie sind die Vorgabe für die Fragen der Umfrage.',
            )}
          </p>
        </div>
        <button onClick={() => setEditing('new')}>{t('Neuer Wert')}</button>
      </div>
      {editing && (
        <ValueForm value={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
      )}
      {values.isLoading && <p className="muted">{t('Laden …')}</p>}
      {values.error && <p className="error">{(values.error as Error).message}</p>}
      {values.data?.length === 0 && (
        <p className="empty">
          {t('Es sind noch keine Unternehmenswerte vorhanden. Legen Sie den ersten Wert an.')}
        </p>
      )}
      <div className="cards">
        {values.data?.map((v) => (
          <ValueCard
            key={v.id}
            value={v}
            onEdit={() => setEditing(v)}
            byFocus={byFocus}
            withoutFocus={
              (items.data ?? []).filter(
                (i) =>
                  !i.focusSentence && i.assignments.some((a) => a.valueId === v.id && a.weight > 0),
              ).length
            }
          />
        ))}
      </div>
    </section>
  );
}

function ValueForm({ value, onDone }: { value: Value | null; onDone: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [name, setName] = useState(value?.name ?? '');
  const [description, setDescription] = useState(value?.description ?? '');
  const [translations, setTranslations] = useState(value?.translations ?? {});
  const save = useMutation({
    mutationFn: () =>
      value
        ? apiFetch<Value>(`/admin/values/${value.id}`, {
            method: 'PUT',
            body: { name, description, translations },
          })
        : apiFetch<Value>('/admin/values', {
            method: 'POST',
            body: { name, description, translations },
          }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['values'] });
      onDone();
    },
  });
  const err = save.error instanceof ApiError ? save.error : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <form className="form panel" onSubmit={submit}>
      <h2>{value ? t('Wert bearbeiten') : t('Neuer Unternehmenswert')}</h2>
      <label>
        {t('Name (1–100 Zeichen)')}
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        <FieldError errors={err?.fieldErrors.name} />
      </label>
      <label>
        {t('Beschreibung (bis 1.000 Zeichen)')}
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={1000}
          rows={3}
        />
        <FieldError errors={err?.fieldErrors.description} />
      </label>
      <TranslationFields
        fields={[
          { key: 'name', label: 'Name', maxLength: 100 },
          { key: 'description', label: 'Beschreibung', maxLength: 1000, multiline: true },
        ]}
        value={translations}
        onChange={setTranslations}
      />
      {err && !err.fieldErrors.name && !err.fieldErrors.description && (
        <p className="error">{err.message}</p>
      )}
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

function ValueCard({
  value,
  onEdit,
  byFocus,
  withoutFocus,
}: {
  value: Value;
  onEdit: () => void;
  byFocus: Map<string, Item[]>;
  withoutFocus: number;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [newSentence, setNewSentence] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['values'] });
  const name = loc(value.name, value.translations, 'name');
  const description = value.description
    ? loc(value.description, value.translations, 'description')
    : '';

  const remove = useMutation({
    mutationFn: () => apiFetch<void>(`/admin/values/${value.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void refresh();
      void qc.invalidateQueries({ queryKey: ['items'] });
    },
  });
  const addSentence = useMutation({
    mutationFn: () =>
      apiFetch<Value>(`/admin/values/${value.id}/focus-sentences`, {
        method: 'POST',
        body: { text: newSentence },
      }),
    onSuccess: () => {
      setNewSentence('');
      void refresh();
    },
  });

  return (
    <article className="card">
      <header className="card-header">
        <h2>{name}</h2>
        <div className="actions">
          <IconButton
            icon="edit"
            label={t('Unternehmenswert „{name}" bearbeiten', { name })}
            onClick={onEdit}
          />
          <IconButton
            icon="delete"
            label={t('Unternehmenswert „{name}" löschen', { name })}
            onClick={() => {
              if (confirm(t('Unternehmenswert „{name}" wirklich löschen?', { name })))
                remove.mutate();
            }}
          />
        </div>
      </header>
      {description && <p>{description}</p>}
      {remove.error && <p className="error">{(remove.error as Error).message}</p>}
      <h3>{t('Fokussätze')}</h3>
      {value.focusSentences.length === 0 && (
        <p className="muted">
          {t('Noch keine Fokussätze. Ohne Fokussatz ist keine KI-Generierung möglich.')}
        </p>
      )}
      <ul className="sentences">
        {value.focusSentences.map((s) => (
          <FocusSentenceRow
            key={s.id}
            sentence={s}
            items={byFocus.get(s.id) ?? []}
            onChanged={refresh}
          />
        ))}
      </ul>
      {withoutFocus > 0 && (
        <p className="muted small">
          {withoutFocus === 1
            ? t('1 Frage zu diesem Wert ist noch keinem Fokussatz zugeordnet.')
            : t('{n} Fragen zu diesem Wert sind noch keinem Fokussatz zugeordnet.', {
                n: withoutFocus,
              })}
        </p>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          addSentence.mutate();
        }}
      >
        <input
          placeholder={t('Neuer Fokussatz (1–500 Zeichen)')}
          value={newSentence}
          maxLength={500}
          onChange={(e) => setNewSentence(e.target.value)}
        />
        <button type="submit" disabled={addSentence.isPending}>
          {t('Hinzufügen')}
        </button>
      </form>
      {addSentence.error && <p className="error">{firstError(addSentence.error)}</p>}
    </article>
  );
}

function FocusSentenceRow({
  sentence,
  items,
  onChanged,
}: {
  sentence: FocusSentence;
  items: Item[];
  onChanged: () => void;
}) {
  const t = useT();
  const { id, text } = sentence;
  const [editing, setEditing] = useState(false);
  const [showItems, setShowItems] = useState(false);
  const [draft, setDraft] = useState(text);
  const [translations, setTranslations] = useState(sentence.translations ?? {});
  const save = useMutation({
    mutationFn: () =>
      apiFetch(`/admin/focus-sentences/${id}`, {
        method: 'PUT',
        body: { text: draft, translations },
      }),
    onSuccess: () => {
      setEditing(false);
      onChanged();
    },
  });
  const remove = useMutation({
    mutationFn: () => apiFetch(`/admin/focus-sentences/${id}`, { method: 'DELETE' }),
    onSuccess: onChanged,
  });

  if (editing) {
    return (
      <li>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <input value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit">{t('Speichern')}</button>
          <button type="button" className="secondary" onClick={() => setEditing(false)}>
            {t('Abbrechen')}
          </button>
        </form>
        <TranslationFields
          fields={[{ key: 'text', label: 'Fokussatz', maxLength: 500 }]}
          value={translations}
          onChange={setTranslations}
          open
        />
        {save.error && <p className="error">{firstError(save.error)}</p>}
      </li>
    );
  }
  return (
    <li>
      <div className="sentence">
        <span>{loc(text, sentence.translations, 'text')}</span>
        <span className="actions">
          <IconButton
            icon="edit"
            label={t('Fokussatz bearbeiten')}
            onClick={() => setEditing(true)}
          />
          <IconButton
            icon="delete"
            label={t('Fokussatz löschen')}
            onClick={() => {
              if (
                confirm(
                  items.length > 0
                    ? t('Fokussatz wirklich löschen? {n} Fragen verlieren damit ihren Fokussatz.', {
                        n: items.length,
                      })
                    : t('Fokussatz wirklich löschen?'),
                )
              )
                remove.mutate();
            }}
          />
        </span>
      </div>
      <button
        type="button"
        className="focus-items-toggle"
        aria-expanded={showItems}
        disabled={items.length === 0}
        onClick={() => setShowItems((v) => !v)}
      >
        {items.length === 0
          ? t('Keine Fragen')
          : items.length === 1
            ? t('1 Frage')
            : t('{n} Fragen', { n: items.length })}
      </button>
      {showItems && (
        <ul className="focus-items">
          {[...items]
            .sort(
              (a, b) =>
                a.perspective.localeCompare(b.perspective) || a.itemType.localeCompare(b.itemType),
            )
            .map((item) => (
              <li key={item.id}>
                <span className={`badge persp-${item.perspective}`}>
                  {t(PERSPECTIVE_LABELS[item.perspective])}
                </span>
                <span className="badge">{t(ITEM_TYPE_LABELS[item.itemType])}</span>
                <span className="focus-item-text">{loc(item.text, item.translations, 'text')}</span>
              </li>
            ))}
        </ul>
      )}
    </li>
  );
}

export function FieldError({ errors }: { errors?: string[] }) {
  if (!errors?.length) return null;
  return <span className="field-error">{errors[0]}</span>;
}

export function firstError(error: unknown): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.fieldErrors)[0]?.[0];
    return first ?? error.message;
  }
  return (error as Error).message;
}
