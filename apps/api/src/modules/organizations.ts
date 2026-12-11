/** Unternehmungen, Mitgliedschaften und Rollen (Anforderung 12 und 19). */
import {
  effectiveRoles,
  MAX_OWN_ORGANIZATIONS,
  memberInputSchema,
  memberRolesSchema,
  organizationArchiveSchema,
  organizationInputSchema,
  ROLES,
  type Locale,
  type Role,
  userSettingsSchema,
} from '@kb/shared';
import { Router } from 'express';
import { orgId, requirePlatformAdmin, requireRole, type Identity } from '../auth/guard.js';
import type { UserDirectory } from '../auth/provider.js';
import type { Sql, Tx } from '../db/client.js';
import { AppError, notFound } from '../http/errors.js';

// ---------------------------------------------------------------------------
// Wer bin ich?
// ---------------------------------------------------------------------------

export interface MeDto {
  userId: string;
  email: string | null;
  platformAdmin: boolean;
  /** Aktive Unternehmungen mit den wirksamen Rollen (Administration umfasst alle, 19.6). */
  organizations: { id: string; name: string; roles: Role[] }[];
  /** Darf der Benutzer noch eine eigene Unternehmung anlegen? (19.3) */
  canCreateOrganization: boolean;
  /** Gespeicherte Sprache der Oberfläche; `null`, solange keine gewählt wurde (13.2). */
  locale: Locale | null;
}

/** Eigene Identität mit allen aktiven Unternehmungen und Rollen; Plattform-Admins sehen alle. */
export async function getMe(sql: Sql, user: Identity): Promise<MeDto> {
  const organizations = user.platformAdmin
    ? (
        await sql<{ id: string; name: string }[]>`
          select id, name from organization where archived_at is null order by lower(name), id`
      ).map((o) => ({ ...o, roles: [...ROLES] as Role[] }))
    : (
        await sql<{ id: string; name: string; roles: Role[] }[]>`
          select o.id, o.name, m.roles
          from organization_member m join organization o on o.id = m.organization_id
          where m.user_id = ${user.userId} and o.archived_at is null
          order by lower(o.name), o.id`
      ).map((o) => ({ ...o, roles: effectiveRoles(o.roles) }));
  const [setting] = await sql<{ locale: Locale }[]>`
    select locale from user_setting where user_id = ${user.userId}`;
  return {
    userId: user.userId,
    email: user.email,
    platformAdmin: user.platformAdmin,
    organizations,
    canCreateOrganization:
      user.platformAdmin || (await ownOrganizationCount(sql, user.userId)) < MAX_OWN_ORGANIZATIONS,
    locale: setting?.locale ?? null,
  };
}

/** Anzahl aktiver Unternehmungen, die der Benutzer selbst angelegt hat (19.3). */
async function ownOrganizationCount(sql: Sql | Tx, userId: string): Promise<number> {
  const [row] = await sql<{ n: number }[]>`
    select count(*)::int as n from organization where created_by = ${userId} and archived_at is null`;
  return row!.n;
}

/** Speichert die Sprache der Oberfläche des angemeldeten Benutzers (13.2). */
export async function saveUserSettings(
  sql: Sql,
  user: Identity,
  body: unknown,
): Promise<{ locale: Locale }> {
  const { locale } = userSettingsSchema.parse(body);
  await sql`
    insert into user_setting (user_id, locale) values (${user.userId}, ${locale})
    on conflict (user_id) do update set locale = excluded.locale, updated_at = now()`;
  return { locale };
}

// ---------------------------------------------------------------------------
// Unternehmungen
// ---------------------------------------------------------------------------

export interface OrganizationDto {
  id: string;
  name: string;
  memberCount: number;
  /** Zeitpunkt der Archivierung; `null` = aktiv (19.7). */
  archivedAt: string | null;
}

function duplicateOrg(err: unknown): AppError | null {
  const e = err as { code?: string; constraint_name?: string };
  if (e.code === '23505' && e.constraint_name === 'organization_name_unique') {
    const msg = 'Es gibt bereits eine aktive Unternehmung mit diesem Namen.';
    return new AppError(409, 'DUPLICATE_NAME', msg, { name: [msg] });
  }
  return null;
}

/** Alle Unternehmungen, auch archivierte (nur Plattform-Administratoren). */
export async function listOrganizations(sql: Sql): Promise<OrganizationDto[]> {
  return sql<OrganizationDto[]>`
    select o.id, o.name, count(m.user_id)::int as "memberCount", o.archived_at as "archivedAt"
    from organization o left join organization_member m on m.organization_id = o.id
    group by o.id order by (o.archived_at is not null), lower(o.name), o.id`;
}

async function getOrganization(sql: Sql, id: string): Promise<OrganizationDto> {
  const [row] = await sql<OrganizationDto[]>`
    select o.id, o.name, o.archived_at as "archivedAt",
           (select count(*)::int from organization_member m where m.organization_id = o.id) as "memberCount"
    from organization o where o.id = ${id}`;
  if (!row) throw notFound('Die Unternehmung');
  return row;
}

/**
 * Legt eine Unternehmung an (19.2, 19.3). Jeder angemeldete Benutzer darf das; wer sie anlegt,
 * wird Mitglied mit der Rolle Administration. Ohne Plattform-Admin-Recht höchstens
 * `MAX_OWN_ORGANIZATIONS` aktive eigene Unternehmungen.
 */
export async function createOrganization(
  sql: Sql,
  user: Identity,
  body: unknown,
): Promise<OrganizationDto> {
  const name = organizationInputSchema.parse(body).name.trim();
  try {
    const id = await sql.begin(async (tx) => {
      // Gleichzeitige Anfragen desselben Benutzers nacheinander zählen.
      await tx`select pg_advisory_xact_lock(hashtext(${'kb-org:' + user.userId}))`;
      if (
        !user.platformAdmin &&
        (await ownOrganizationCount(tx, user.userId)) >= MAX_OWN_ORGANIZATIONS
      ) {
        throw new AppError(
          409,
          'ORGANIZATION_LIMIT',
          `Sie können höchstens ${MAX_OWN_ORGANIZATIONS} eigene Unternehmungen anlegen.`,
        );
      }
      const [row] = await tx<{ id: string }[]>`
        insert into organization (name, created_by) values (${name}, ${user.userId}) returning id`;
      await tx`
        insert into organization_member (organization_id, user_id, email, roles)
        values (${row!.id}, ${user.userId}, ${user.email ?? ''}, ${['ADMIN']})`;
      return row!.id;
    });
    return getOrganization(sql, id);
  } catch (err) {
    throw duplicateOrg(err) ?? err;
  }
}

/** Umbenennen durch Administration der Unternehmung oder Plattform-Administratoren (19.5). */
export async function renameOrganization(
  sql: Sql,
  id: string,
  body: unknown,
): Promise<OrganizationDto> {
  const name = organizationInputSchema.parse(body).name.trim();
  try {
    const rows = await sql`update organization set name = ${name} where id = ${id} returning id`;
    if (rows.length === 0) throw notFound('Die Unternehmung');
  } catch (err) {
    throw duplicateOrg(err) ?? err;
  }
  return getOrganization(sql, id);
}

/**
 * Archiviert eine Unternehmung (19.7): Sie verschwindet für alle Mitglieder, ihre Daten bleiben
 * erhalten. Laufende Kampagnen nehmen ab dann keine Antworten mehr an.
 */
export async function archiveOrganization(
  sql: Sql,
  id: string,
  body: unknown,
): Promise<OrganizationDto> {
  const { confirmName } = organizationArchiveSchema.parse(body);
  const org = await getOrganization(sql, id);
  if (org.archivedAt) {
    throw new AppError(409, 'ALREADY_ARCHIVED', 'Die Unternehmung ist bereits archiviert.');
  }
  if (confirmName.trim() !== org.name) {
    const msg = 'Der eingegebene Name stimmt nicht mit dem Namen der Unternehmung überein.';
    throw new AppError(422, 'CONFIRMATION_MISMATCH', msg, { confirmName: [msg] });
  }
  await sql`update organization set archived_at = now() where id = ${id}`;
  return getOrganization(sql, id);
}

/** Stellt eine archivierte Unternehmung wieder her (nur Plattform-Administratoren, 19.8). */
export async function restoreOrganization(sql: Sql, id: string): Promise<OrganizationDto> {
  try {
    const rows = await sql`
      update organization set archived_at = null where id = ${id} and archived_at is not null returning id`;
    if (rows.length === 0) {
      await getOrganization(sql, id);
      throw new AppError(409, 'NOT_ARCHIVED', 'Die Unternehmung ist nicht archiviert.');
    }
  } catch (err) {
    throw duplicateOrg(err) ?? err;
  }
  return getOrganization(sql, id);
}

// ---------------------------------------------------------------------------
// Benutzer einer Unternehmung (Rolle Administration)
// ---------------------------------------------------------------------------

export interface MemberDto {
  userId: string;
  email: string;
  roles: Role[];
}

export async function listMembers(sql: Sql, org: string): Promise<MemberDto[]> {
  return sql<MemberDto[]>`
    select user_id as "userId", email, roles from organization_member
    where organization_id = ${org} order by lower(email)`;
}

/**
 * Ordnet einen Benutzer per E-Mail der Unternehmung zu. Existiert noch kein Konto, wird es
 * eingeladen, sofern Einladungen konfiguriert sind.
 */
export async function addMember(
  sql: Sql,
  directory: UserDirectory,
  org: string,
  body: unknown,
  inviteRedirect?: string,
): Promise<MemberDto & { invited: boolean }> {
  const { email, roles } = memberInputSchema.parse(body);
  let user = await directory.findByEmail(email);
  let invited = false;
  if (!user) {
    user = await directory.invite(email, inviteRedirect);
    if (!user) {
      throw new AppError(
        404,
        'USER_NOT_FOUND',
        'Zu dieser E-Mail-Adresse gibt es noch kein Konto, und Einladungen per E-Mail sind nicht eingerichtet. Bitten Sie die Person, sich zuerst zu registrieren.',
        { email: ['Zu dieser E-Mail-Adresse gibt es noch kein Konto.'] },
      );
    }
    invited = true;
  }
  const [existing] = await sql`
    select 1 from organization_member where organization_id = ${org} and user_id = ${user.id}`;
  if (existing) {
    throw new AppError(
      409,
      'ALREADY_MEMBER',
      'Dieser Benutzer ist der Unternehmung bereits zugeordnet.',
      {
        email: ['Dieser Benutzer ist der Unternehmung bereits zugeordnet.'],
      },
    );
  }
  await sql`
    insert into organization_member (organization_id, user_id, email, roles)
    values (${org}, ${user.id}, ${user.email}, ${roles})`;
  return { userId: user.id, email: user.email, roles, invited };
}

/** Prüft, dass nach einer Änderung noch mindestens ein Mitglied die Administration hat. */
async function assertAdminRemains(
  sql: Sql,
  org: string,
  changedUserId: string,
  newRoles: Role[] | null,
) {
  const members = await listMembers(sql, org);
  if (!members.some((m) => m.roles.includes('ADMIN'))) return;
  const remaining = members.filter((m) =>
    m.userId === changedUserId ? newRoles?.includes('ADMIN') : m.roles.includes('ADMIN'),
  );
  if (remaining.length === 0) {
    throw new AppError(
      409,
      'LAST_ADMIN',
      'Mindestens ein Benutzer muss die Rolle „Administration" behalten.',
    );
  }
}

export async function updateMemberRoles(
  sql: Sql,
  org: string,
  userId: string,
  body: unknown,
): Promise<MemberDto> {
  const { roles } = memberRolesSchema.parse(body);
  await assertAdminRemains(sql, org, userId, roles);
  const [row] = await sql<MemberDto[]>`
    update organization_member set roles = ${roles}
    where organization_id = ${org} and user_id = ${userId}
    returning user_id as "userId", email, roles`;
  if (!row) throw notFound('Der Benutzer');
  return row;
}

export async function removeMember(sql: Sql, org: string, userId: string): Promise<void> {
  await assertAdminRemains(sql, org, userId, null);
  const rows = await sql`
    delete from organization_member where organization_id = ${org} and user_id = ${userId} returning user_id`;
  if (rows.length === 0) throw notFound('Der Benutzer');
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

/** Routen ohne Unternehmungs-Kontext: eigene Identität und Verwaltung der Unternehmungen. */
export function accountRouter(sql: () => Sql): Router {
  const r = Router();
  r.get('/me', async (req, res) => {
    res.json(await getMe(sql(), req.user!));
  });
  r.put('/me/settings', async (req, res) => {
    res.json(await saveUserSettings(sql(), req.user!, req.body));
  });
  r.get('/organizations', requirePlatformAdmin, async (_req, res) => {
    res.json(await listOrganizations(sql()));
  });
  // Jeder angemeldete Benutzer darf eine Unternehmung anlegen (19.2).
  r.post('/organizations', async (req, res) => {
    res.status(201).json(await createOrganization(sql(), req.user!, req.body));
  });
  r.put('/organizations/:id', requirePlatformAdmin, async (req, res) => {
    res.json(await renameOrganization(sql(), String(req.params.id), req.body));
  });
  r.post('/organizations/:id/archive', requirePlatformAdmin, async (req, res) => {
    res.json(await archiveOrganization(sql(), String(req.params.id), req.body));
  });
  r.post('/organizations/:id/restore', requirePlatformAdmin, async (req, res) => {
    res.json(await restoreOrganization(sql(), String(req.params.id)));
  });
  return r;
}

/** Benutzer der aktiven Unternehmung (nach `orgContext`). */
export function membersRouter(sql: () => Sql, directory: () => UserDirectory): Router {
  const r = Router();
  const admin = requireRole('ADMIN');
  // Die aktive Unternehmung selbst (19.5, 19.7)
  r.get('/organization', admin, async (req, res) => {
    res.json(await getOrganization(sql(), orgId(req)));
  });
  r.put('/organization', admin, async (req, res) => {
    res.json(await renameOrganization(sql(), orgId(req), req.body));
  });
  r.post('/organization/archive', admin, async (req, res) => {
    res.json(await archiveOrganization(sql(), orgId(req), req.body));
  });
  r.get('/members', admin, async (req, res) => {
    res.json(await listMembers(sql(), orgId(req)));
  });
  r.post('/members', admin, async (req, res) => {
    const origin = req.header('origin');
    res
      .status(201)
      .json(
        await addMember(
          sql(),
          directory(),
          orgId(req),
          req.body,
          origin ? `${origin}/admin` : undefined,
        ),
      );
  });
  r.put('/members/:userId', admin, async (req, res) => {
    res.json(await updateMemberRoles(sql(), orgId(req), String(req.params.userId), req.body));
  });
  r.delete('/members/:userId', admin, async (req, res) => {
    await removeMember(sql(), orgId(req), String(req.params.userId));
    res.status(204).end();
  });
  return r;
}
