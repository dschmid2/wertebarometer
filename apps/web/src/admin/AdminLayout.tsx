import type { Role } from '@kb/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Wordmark } from '../BrandMark';
import { useLocale, useT } from '../i18n';
import { HowItWorksArticle } from '../info/HowItWorks';
import { apiFetch } from '../lib/api';
import { auth } from '../lib/auth';
import { AccountPage, SetPasswordPage } from './AccountPage';
import { AuthProvider, useAuth } from './auth';
import { CampaignDetailPage } from './CampaignDetailPage';
import { CampaignsPage } from './CampaignsPage';
import { EvaluationPage } from './EvaluationPage';
import { ItemsPage } from './ItemsPage';
import { LoginPage } from './LoginPage';
import { MembersPage } from './MembersPage';
import { OrganizationsPage } from './OrganizationsPage';
import {
  NewOrganizationForm,
  NewOrganizationPage,
  OrganizationSettingsPage,
} from './OrganizationSettingsPage';
import { TrendsPage } from './TrendsPage';
import type { Me } from './types';
import { ValuesPage } from './ValuesPage';
import { UserMenu } from './UserMenu';
import { useWorkspace, WorkspaceProvider } from './workspace';

export function AdminLayout() {
  return (
    <AuthProvider>
      <AdminGate />
    </AuthProvider>
  );
}

/** Ohne gültige Sitzung wird nur die Anmeldeseite angezeigt (1.4). */
function AdminGate() {
  const t = useT();
  const { session, loading } = useAuth();
  // Einladungs- oder Wiederherstellungslink: zuerst ein Passwort festlegen (1.9).
  const [link, setLink] = useState(() => auth?.pendingPasswordLink() ?? null);
  if (loading) return <p className="page muted">{t('Laden …')}</p>;
  if (link) {
    return (
      <SetPasswordPage
        type={link}
        onDone={() => {
          if (!session) {
            sessionStorage.setItem(
              'kb-login-notice',
              'Ihr Passwort ist festgelegt. Bitte melden Sie sich an.',
            );
          }
          setLink(null);
        }}
      />
    );
  }
  if (!session) return <LoginPage />;
  return <MeLoader />;
}

/** Lädt Identität, Unternehmungen und Rollen; bei 401 wird abgemeldet. */
function MeLoader() {
  const t = useT();
  const { setLocale } = useLocale();
  const { session } = useAuth();
  const me = useQuery({
    queryKey: ['me', session?.user.id],
    queryFn: () => apiFetch<Me>('/admin/me'),
  });
  // Im Profil gespeicherte Sprache übernehmen (13.2)
  const savedLocale = me.data?.locale ?? null;
  useEffect(() => {
    if (savedLocale) setLocale(savedLocale);
  }, [savedLocale, setLocale]);
  if (me.isLoading) return <p className="page muted">{t('Laden …')}</p>;
  if (me.error || !me.data) {
    return <p className="page error">{(me.error as Error)?.message ?? t('Fehler beim Laden.')}</p>;
  }
  return (
    <WorkspaceProvider me={me.data}>
      <AdminShell />
    </WorkspaceProvider>
  );
}

/** Zeigt eine Seite nur mit passender Rolle (12); sonst einen Hinweis. */
function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const t = useT();
  const { hasRole } = useWorkspace();
  if (!hasRole(...roles)) {
    return <p className="empty">{t('Für diesen Bereich fehlt Ihnen die nötige Rolle.')}</p>;
  }
  return <>{children}</>;
}

function AdminShell() {
  const t = useT();
  const { me, org, selectOrg, hasRole } = useWorkspace();
  const location = useLocation();
  const onAccount = location.pathname.startsWith('/admin/konto');
  const onInfo = location.pathname.startsWith('/admin/so-funktionierts');
  const start = hasRole('WERTE')
    ? 'werte'
    : hasRole('KAMPAGNEN')
      ? 'kampagnen'
      : hasRole('AUSWERTUNG')
        ? 'auswertung'
        : me.platformAdmin
          ? 'unternehmungen'
          : null;

  return (
    <div className="admin">
      <header className="admin-header">
        <NavLink
          to="/admin"
          className="wordmark"
          aria-label={t('Wertebarometer – Startseite der Administration')}
        >
          <Wordmark />
        </NavLink>
        <nav>
          {hasRole('WERTE') && <NavLink to="/admin/werte">{t('Werte')}</NavLink>}
          {hasRole('WERTE') && <NavLink to="/admin/fragen">{t('Fragen')}</NavLink>}
          {hasRole('KAMPAGNEN') && <NavLink to="/admin/kampagnen">{t('Kampagnen')}</NavLink>}
          {hasRole('AUSWERTUNG') && <NavLink to="/admin/auswertung">{t('Auswertung')}</NavLink>}
          <NavLink to="/admin/so-funktionierts">{t("So funktioniert's")}</NavLink>
        </nav>
        <span className="spacer" />
        {me.organizations.length > 1 ? (
          <select
            className="org-select"
            value={org?.id ?? ''}
            onChange={(e) => selectOrg(e.target.value)}
            aria-label={t('Aktive Unternehmung')}
          >
            {me.organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : (
          org && <span className="org-name">{org.name}</span>
        )}
        <UserMenu />
      </header>
      <main className="page" key={org?.id ?? 'none'}>
        {onAccount ? (
          <AccountPage />
        ) : onInfo ? (
          <HowItWorksArticle />
        ) : location.pathname.startsWith('/admin/unternehmung/neu') ? (
          <NewOrganizationPage />
        ) : !org && !me.platformAdmin ? (
          <div className="welcome">
            <span className="eyebrow">{t('Willkommen')}</span>
            <h1>{t('Ihre erste Unternehmung')}</h1>
            <p className="muted">
              {t(
                'Legen Sie eine eigene Unternehmung an, um Werte, Fragen und Umfragen zu erfassen. Wurden Sie in eine bestehende Unternehmung eingeladen, erscheint sie hier, sobald die Administration Sie hinzugefügt hat.',
              )}
            </p>
            <NewOrganizationForm />
          </div>
        ) : (
          <Routes>
            <Route index element={start ? <Navigate to={start} replace /> : null} />
            <Route
              path="werte"
              element={
                <Guard roles={['WERTE']}>
                  <ValuesPage />
                </Guard>
              }
            />
            <Route
              path="fragen"
              element={
                <Guard roles={['WERTE']}>
                  <ItemsPage />
                </Guard>
              }
            />
            <Route path="items" element={<Navigate to="../fragen" replace />} />
            <Route
              path="benutzer"
              element={
                <Guard roles={['ADMIN']}>
                  <MembersPage />
                </Guard>
              }
            />
            <Route
              path="unternehmung"
              element={
                <Guard roles={['ADMIN']}>
                  <OrganizationSettingsPage />
                </Guard>
              }
            />
            <Route
              path="unternehmungen"
              element={
                me.platformAdmin ? (
                  <OrganizationsPage />
                ) : (
                  <p className="empty">{t('Nur für Plattform-Administratoren.')}</p>
                )
              }
            />
            <Route
              path="kampagnen"
              element={
                <Guard roles={['KAMPAGNEN']}>
                  <CampaignsPage />
                </Guard>
              }
            />
            <Route
              path="kampagnen/:id"
              element={
                <Guard roles={['KAMPAGNEN']}>
                  <CampaignDetailPage />
                </Guard>
              }
            />
            <Route
              path="kampagnen/:id/auswertung"
              element={
                <Guard roles={['AUSWERTUNG']}>
                  <EvaluationPage />
                </Guard>
              }
            />
            <Route
              path="auswertung"
              element={
                <Guard roles={['AUSWERTUNG']}>
                  <TrendsPage />
                </Guard>
              }
            />
            <Route path="*" element={<p className="muted">{t('Seite nicht gefunden.')}</p>} />
          </Routes>
        )}
      </main>
    </div>
  );
}
