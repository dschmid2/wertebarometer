import { MAX_OWN_ORGANIZATIONS } from '@kb/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, apiFetch } from '../lib/api';
import type { Organization } from './types';
import { FieldError, firstError } from './ValuesPage';
import { useWorkspace } from './workspace';
import { useT } from '../i18n';

/**
 * Neue eigene Unternehmung anlegen (19.2, 19.3). Wer sie anlegt, wird darin Administration;
 * danach ist sie die aktive Unternehmung.
 */
export function NewOrganizationForm({ title }: { title?: string }) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { me, selectOrg } = useWorkspace();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () =>
      apiFetch<Organization>('/admin/organizations', { method: 'POST', body: { name } }),
    onSuccess: async (o) => {
      setName('');
      // Erst die Identität neu laden, damit die neue Unternehmung wählbar ist.
      await qc.refetchQueries({ queryKey: ['me'] });
      void qc.invalidateQueries({ queryKey: ['me-organizations'] });
      selectOrg(o.id);
      navigate('/admin/werte');
    },
  });
  const err = create.error instanceof ApiError ? create.error : null;

  if (!me.canCreateOrganization) {
    return (
      <p className="muted">
        {t(
          'Sie haben bereits {max} eigene Unternehmungen. Archivieren Sie eine davon, um eine neue anzulegen.',
          { max: MAX_OWN_ORGANIZATIONS },
        )}
      </p>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <form className="form panel" onSubmit={submit}>
      <h2>{title ?? t('Neue Unternehmung')}</h2>
      <p className="muted small">
        {t(
          'Sie werden darin Administration und können Werte, Fragen und Kampagnen erfassen sowie weitere Personen einladen.',
        )}
      </p>
      <div className="inline-form">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('Name der Unternehmung')}
          maxLength={200}
          aria-label={t('Name der Unternehmung')}
        />
        <button type="submit" disabled={create.isPending}>
          {t('Anlegen')}
        </button>
      </div>
      <FieldError errors={err?.fieldErrors.name} />
      {err && !err.fieldErrors.name && <p className="error">{err.message}</p>}
    </form>
  );
}

/** Seite „Neue Unternehmung“ aus dem Benutzermenü. */
export function NewOrganizationPage() {
  const t = useT();
  return (
    <section>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{t('Unternehmungen')}</span>
          <h1>{t('Neue Unternehmung')}</h1>
        </div>
      </div>
      <NewOrganizationForm title={t('Name')} />
    </section>
  );
}

/** Einstellungen der aktiven Unternehmung: umbenennen und archivieren (19.5, 19.7). */
export function OrganizationSettingsPage() {
  const t = useT();
  const qc = useQueryClient();
  const { org } = useWorkspace();
  const current = useQuery({
    queryKey: ['organization'],
    queryFn: () => apiFetch<Organization>('/admin/organization'),
  });
  const [name, setName] = useState<string | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const rename = useMutation({
    mutationFn: () =>
      apiFetch<Organization>('/admin/organization', {
        method: 'PUT',
        body: { name: name ?? current.data?.name ?? '' },
      }),
    onSuccess: () => {
      setName(null);
      void qc.invalidateQueries({ queryKey: ['me'] });
      void qc.invalidateQueries({ queryKey: ['organization'] });
    },
  });
  const archive = useMutation({
    mutationFn: () =>
      apiFetch<Organization>('/admin/organization/archive', {
        method: 'POST',
        body: { confirmName },
      }),
    onSuccess: async () => {
      // Die Unternehmung verschwindet; die Identität neu laden wählt eine andere aus.
      await qc.refetchQueries({ queryKey: ['me'] });
    },
  });
  const renameErr = rename.error instanceof ApiError ? rename.error : null;
  const archiveErr = archive.error instanceof ApiError ? archive.error : null;
  const value = name ?? current.data?.name ?? '';

  return (
    <section>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{org?.name}</span>
          <h1>{t('Unternehmung')}</h1>
          <p className="muted">
            {t(
              'Name und Archivierung der aktiven Unternehmung. Benutzer und Rechte verwalten Sie unter „Benutzer“.',
            )}
          </p>
        </div>
      </div>
      {current.error && <p className="error">{firstError(current.error)}</p>}
      <form
        className="form panel"
        onSubmit={(e) => {
          e.preventDefault();
          rename.mutate();
        }}
      >
        <h2>{t('Name')}</h2>
        <div className="inline-form">
          <input
            value={value}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            aria-label={t('Name der Unternehmung')}
          />
          <button type="submit" disabled={rename.isPending || name === null}>
            {t('Speichern')}
          </button>
        </div>
        <FieldError errors={renameErr?.fieldErrors.name} />
        {rename.isSuccess && name === null && (
          <p className="muted small" role="status">
            {t('Gespeichert.')}
          </p>
        )}
      </form>
      <form
        className="form panel danger-zone"
        onSubmit={(e) => {
          e.preventDefault();
          archive.mutate();
        }}
      >
        <h2>{t('Unternehmung archivieren')}</h2>
        <p className="muted small">
          {t(
            'Die Unternehmung verschwindet danach für alle Mitglieder, laufende Umfragen nehmen keine Antworten mehr an. Werte, Fragen, Kampagnen und Antworten bleiben gespeichert; wiederherstellen kann sie nur ein Plattform-Administrator.',
          )}
        </p>
        <label>
          {t('Zur Bestätigung den Namen „{name}“ eingeben', { name: current.data?.name ?? '' })}
          <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
        </label>
        <FieldError errors={archiveErr?.fieldErrors.confirmName} />
        <div>
          <button
            type="submit"
            className="danger"
            disabled={archive.isPending || confirmName.trim() !== current.data?.name}
          >
            {t('Archivieren')}
          </button>
        </div>
      </form>
    </section>
  );
}
