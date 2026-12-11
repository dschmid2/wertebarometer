/**
 * Verteilung über den öffentlichen Kampagnen-Link (Anforderung 7) und Teilnahme (Anforderung 8).
 *
 * Anonymität:
 * - Die Teilnahmekennung ist ein zufälliger Code aus dem Browser. Gespeichert wird nur ein Hash
 *   je Kampagne (SHA-256 aus Kampagne und Code), damit Kennungen verschiedener Kampagnen nicht
 *   verknüpfbar sind (7.6).
 * - Die gespeicherte Antwort (`participation`, `answer_item`) enthält keinen Verweis auf Link,
 *   Kennung oder Sitzung und nur den Kalendertag (7.19, 8.9).
 */
import { randomBytes, randomInt, createHash } from 'node:crypto';
import {
  answerSubmissionSchema,
  campaignGroupSchema,
  type Translations,
  drawBalanced,
  round2,
  type ItemType,
  type Perspective,
  type SelectionMode,
} from '@kb/shared';
import { Router } from 'express';
import { z } from 'zod';
import { orgId, requireRole } from '../auth/guard.js';
import type { Sql, Tx } from '../db/client.js';
import { AppError, notFound } from '../http/errors.js';

// ---------------------------------------------------------------------------
// Administration: Kampagnen-Link (7.1, 7.2, 7.15, 7.16)
// ---------------------------------------------------------------------------

/** Teilnehmerkreis mit seinem Umfrage-Link (17.1–17.4). */
export interface CampaignGroupDto {
  id: string;
  name: string;
  /** Gültiger Link; `null`, wenn der Link deaktiviert wurde. */
  link: { token: string; createdAt: string } | null;
  /**
   * Abgegebene Antworten dieses Kreises. Unter der Anonymitätsschwelle (aber > 0) nur als
   * `belowThreshold` (17.7).
   */
  participations: number | null;
  belowThreshold: boolean;
}

/** Zufälliger, URL-tauglicher Link-Token (144 Bit). */
const newToken = () => randomBytes(18).toString('base64url');

async function lockActiveCampaign(tx: Tx, org: string, id: string) {
  const [c] = await tx<{ status: string; distributionMode: string }[]>`
    select status, distribution_mode as "distributionMode"
    from campaign where id = ${id} and organization_id = ${org} for update`;
  if (!c) throw notFound('Die Kampagne');
  if (c.status !== 'AKTIV') {
    throw new AppError(
      409,
      'CAMPAIGN_NOT_ACTIVE',
      'Ein Umfrage-Link kann nur für eine aktive Kampagne erzeugt werden.',
    );
  }
  if (c.distributionMode !== 'PUBLIC_LINK') {
    throw new AppError(409, 'WRONG_DISTRIBUTION_MODE', 'Die Kampagne verwendet Einmal-Links.');
  }
}

async function assertCampaign(sql: Sql | Tx, org: string, id: string) {
  const [c] = await sql`select 1 from campaign where id = ${id} and organization_id = ${org}`;
  if (!c) throw notFound('Die Kampagne');
}

export async function listCampaignGroups(
  sql: Sql | Tx,
  org: string,
  campaignId: string,
): Promise<CampaignGroupDto[]> {
  const [c] = await sql<{ threshold: number }[]>`
    select anonymity_threshold as threshold from campaign
    where id = ${campaignId} and organization_id = ${org}`;
  if (!c) throw notFound('Die Kampagne');
  const rows = await sql<
    { id: string; name: string; token: string | null; createdAt: Date | null; n: number }[]
  >`
    select g.id, g.name, l.link_token as token, l.created_at as "createdAt",
           (select count(*) from participation p where p.group_id = g.id)::int as n
    from campaign_group g
    left join campaign_link l on l.group_id = g.id and l.revoked_at is null
    where g.campaign_id = ${campaignId}
    order by g.created_at, g.name`;
  return rows.map((r) => {
    const below = r.n > 0 && r.n < c.threshold;
    return {
      id: r.id,
      name: r.name,
      link: r.token ? { token: r.token, createdAt: r.createdAt!.toISOString() } : null,
      participations: below ? null : r.n,
      belowThreshold: below,
    };
  });
}

const duplicateName = () =>
  new AppError(409, 'DUPLICATE_GROUP', 'Diesen Teilnehmerkreis gibt es in der Kampagne schon.', {
    name: ['Diesen Teilnehmerkreis gibt es in der Kampagne schon.'],
  });

async function insertLink(tx: Tx, campaignId: string, groupId: string) {
  await tx`update campaign_link set revoked_at = now()
           where group_id = ${groupId} and revoked_at is null`;
  await tx`insert into campaign_link (campaign_id, group_id, link_token)
           values (${campaignId}, ${groupId}, ${newToken()})`;
}

/** Neuer Teilnehmerkreis mit eigenem Link (17.1). */
export async function createCampaignGroup(
  sql: Sql,
  org: string,
  campaignId: string,
  body: unknown,
): Promise<CampaignGroupDto[]> {
  const { name } = campaignGroupSchema.parse(body);
  return sql.begin(async (tx) => {
    await lockActiveCampaign(tx, org, campaignId);
    const [dup] = await tx`select 1 from campaign_group
      where campaign_id = ${campaignId} and lower(btrim(name)) = lower(${name.trim()})`;
    if (dup) throw duplicateName();
    const [g] = await tx<{ id: string }[]>`
      insert into campaign_group (campaign_id, name) values (${campaignId}, ${name.trim()})
      returning id`;
    await insertLink(tx, campaignId, g!.id);
    return listCampaignGroups(tx, org, campaignId);
  });
}

async function groupOf(tx: Tx, campaignId: string, groupId: string) {
  const [g] =
    await tx`select 1 from campaign_group where id = ${groupId} and campaign_id = ${campaignId}`;
  if (!g) throw notFound('Der Teilnehmerkreis');
}

/** Teilnehmerkreis umbenennen; die Antworten bleiben zugeordnet (17.3). */
export async function renameCampaignGroup(
  sql: Sql,
  org: string,
  campaignId: string,
  groupId: string,
  body: unknown,
): Promise<CampaignGroupDto[]> {
  const { name } = campaignGroupSchema.parse(body);
  return sql.begin(async (tx) => {
    await assertCampaign(tx, org, campaignId);
    await groupOf(tx, campaignId, groupId);
    const [dup] = await tx`select 1 from campaign_group
      where campaign_id = ${campaignId} and id <> ${groupId}
        and lower(btrim(name)) = lower(${name.trim()})`;
    if (dup) throw duplicateName();
    await tx`update campaign_group set name = ${name.trim()} where id = ${groupId}`;
    return listCampaignGroups(tx, org, campaignId);
  });
}

/** Neuen Link erzeugen – der bisherige wird ungültig, der Kreis bleibt (7.15, 17.3). */
export async function replaceGroupLink(
  sql: Sql,
  org: string,
  campaignId: string,
  groupId: string,
): Promise<CampaignGroupDto[]> {
  return sql.begin(async (tx) => {
    await lockActiveCampaign(tx, org, campaignId);
    await groupOf(tx, campaignId, groupId);
    await insertLink(tx, campaignId, groupId);
    return listCampaignGroups(tx, org, campaignId);
  });
}

/** Link deaktivieren: Der Kreis und seine Antworten bleiben, neue Teilnahmen sind gesperrt (17.3). */
export async function revokeGroupLink(
  sql: Sql,
  org: string,
  campaignId: string,
  groupId: string,
): Promise<CampaignGroupDto[]> {
  return sql.begin(async (tx) => {
    await assertCampaign(tx, org, campaignId);
    await groupOf(tx, campaignId, groupId);
    await tx`update campaign_link set revoked_at = now()
             where group_id = ${groupId} and revoked_at is null`;
    return listCampaignGroups(tx, org, campaignId);
  });
}

export function campaignLinkRouter(sql: () => Sql): Router {
  const r = Router();
  const role = requireRole('KAMPAGNEN');
  const ids = (req: { params: Record<string, string | string[] | undefined> }) =>
    [String(req.params.id), String(req.params.groupId)] as const;
  r.get('/campaigns/:id/groups', role, async (req, res) => {
    res.json(await listCampaignGroups(sql(), orgId(req), String(req.params.id)));
  });
  r.post('/campaigns/:id/groups', role, async (req, res) => {
    res
      .status(201)
      .json(await createCampaignGroup(sql(), orgId(req), String(req.params.id), req.body));
  });
  r.put('/campaigns/:id/groups/:groupId', role, async (req, res) => {
    res.json(await renameCampaignGroup(sql(), orgId(req), ...ids(req), req.body));
  });
  r.post('/campaigns/:id/groups/:groupId/link', role, async (req, res) => {
    res.json(await replaceGroupLink(sql(), orgId(req), ...ids(req)));
  });
  r.delete('/campaigns/:id/groups/:groupId/link', role, async (req, res) => {
    res.json(await revokeGroupLink(sql(), orgId(req), ...ids(req)));
  });
  return r;
}

// ---------------------------------------------------------------------------
// Teilnahme: öffnen und absenden (7.3–7.4, 7.11–7.13, 7.17, 8.1–8.15)
// ---------------------------------------------------------------------------

export interface SurveyItemDto {
  id: string;
  text: string;
  itemType: ItemType;
  perspective: Perspective;
  /** Übersetzungen des Fragetexts (13.8); deutsch ist `text`. */
  translations: Translations<'text'>;
  /** Ersatzfrage, weil die Person bei einer anderen Frage „Betrifft mich nicht“ wählte (16.6). */
  extra?: boolean;
}

export type OpenSurveyResult =
  | {
      state: 'OK';
      campaignId: string;
      title: string;
      items: SurveyItemDto[];
      /** Anzahl der verfügbaren (aktiven) Fragen der Kampagne – für den Hinweis zur Auswahl. */
      poolSize: number;
      /** Zufällige Auswahl: „Betrifft mich nicht“ zieht eine Ersatzfrage (16.4). */
      replacements: boolean;
    }
  | { state: 'UNAVAILABLE' }
  | { state: 'ALREADY_PARTICIPATED' };

const participantCodeSchema = z.object({
  code: z.string().min(16, 'Ungültige Teilnahmekennung.').max(200, 'Ungültige Teilnahmekennung.'),
});

/** Hash der Teilnahmekennung je Kampagne – der Server sieht den Code selbst nie dauerhaft. */
export const participantHash = (campaignId: string, code: string) =>
  createHash('sha256').update(`${campaignId}:${code}`).digest('hex');

const invalidLink = () =>
  new AppError(404, 'INVALID_LINK', 'Dieser Umfrage-Link ist ungültig oder nicht mehr gültig.');

interface LinkedCampaign {
  id: string;
  title: string;
  status: string;
  itemsPerParticipant: number | null;
  selectionMode: SelectionMode;
  /** Teilnehmerkreis des Links (17.2). */
  groupId: string;
}

async function campaignForToken(sql: Sql | Tx, token: string, lock = false) {
  // Kampagnen einer archivierten Unternehmung gelten als nicht verfügbar (19.7).
  const [c] = await sql<LinkedCampaign[]>`
    select c.id, c.title,
           case when o.archived_at is null then c.status else 'ARCHIVIERT' end as status,
           c.items_per_participant as "itemsPerParticipant",
           c.selection_mode as "selectionMode", l.group_id as "groupId"
    from campaign_link l join campaign c on c.id = l.campaign_id
    join organization o on o.id = c.organization_id
    where l.link_token = ${token} and l.revoked_at is null
    ${lock ? sql`for update of c` : sql``}`;
  if (!c) throw invalidLink();
  return c;
}

/** Aktive (nicht deaktivierte) Snapshot-Items der Kampagne, optional eingeschränkt. */
interface PoolItem extends Omit<SurveyItemDto, 'extra'> {
  /** Wert mit der höchsten Gewichtung; Grundlage der ausgewogenen Ziehung (8.18). */
  primaryValueId: string;
}

async function activeItems(sql: Sql | Tx, campaignId: string, only?: string[]) {
  return sql<PoolItem[]>`
    select si.id, si.text, si.item_type as "itemType", si.perspective, i.translations,
           coalesce((select sa.value_id::text from snapshot_assignment sa
                     where sa.snapshot_item_id = si.id
                     order by sa.weight desc, sa.value_id limit 1), '') as "primaryValueId"
    from snapshot_item si join item i on i.id = si.item_version_id
    where si.campaign_id = ${campaignId} and si.deactivated_at is null
      ${only ? sql`and si.id = any(${only}::uuid[])` : sql``}`;
}

async function activeCount(sql: Sql | Tx, campaignId: string) {
  const [row] = await sql<{ n: number }[]>`
    select count(*)::int as n from snapshot_item
    where campaign_id = ${campaignId} and deactivated_at is null`;
  return row!.n;
}

/** Nur die für Teilnehmende bestimmten Felder ausgeben. */
const toDto = (
  { id, text, itemType, perspective, translations }: PoolItem,
  extra = false,
): SurveyItemDto => ({
  id,
  text,
  itemType,
  perspective,
  translations,
  ...(extra ? { extra: true } : {}),
});

export async function openSurvey(
  sql: Sql,
  token: string,
  body: unknown,
): Promise<OpenSurveyResult> {
  const { code } = participantCodeSchema.parse(body);
  return sql.begin(async (tx) => {
    const c = await campaignForToken(tx, token, true);
    // Entwurf und abgeschlossen: einheitlicher Hinweis ohne Unterscheidung (7.11)
    if (c.status !== 'AKTIV') return { state: 'UNAVAILABLE' };
    const hash = participantHash(c.id, code);
    const [marker] = await tx`
      select 1 from participant_marker
      where campaign_id = ${c.id} and code_hash = ${hash} and status = 'TEILGENOMMEN'`;
    if (marker) return { state: 'ALREADY_PARTICIPATED' };

    // Bestehende Teilmenge wiederverwenden, ohne inzwischen deaktivierte Items (8.11, 8.12)
    const [session] = await tx<{ drawn: string[]; extra: string[] }[]>`
      select drawn_snapshot_item_ids as drawn, extra_snapshot_item_ids as extra from survey_session
      where campaign_id = ${c.id} and access_key_hash = ${hash}`;
    if (session) {
      const items = await activeItems(tx, c.id, session.drawn);
      if (items.length === 0) return { state: 'UNAVAILABLE' };
      return {
        state: 'OK',
        campaignId: c.id,
        title: c.title,
        items: inOrder(items, session.drawn, new Set(session.extra)),
        poolSize: await activeCount(tx, c.id),
        replacements: c.selectionMode === 'ZUFALL',
      };
    }

    // Erstes Öffnen: zufällige, ausgewogene Teilmenge aus den aktiven Items ziehen (8.1, 8.18):
    // gleich viele Fragen je Hauptwert und darin je Perspektive
    const pool = await activeItems(tx, c.id);
    if (pool.length === 0) return { state: 'UNAVAILABLE' };
    const k = Math.min(c.itemsPerParticipant ?? pool.length, pool.length);
    const drawn = drawBalanced(
      pool,
      k,
      [(i) => i.primaryValueId, (i) => i.perspective],
      () => randomInt(0, 2 ** 32) / 2 ** 32,
    ).map((i) => i.id);
    await tx`insert into survey_session (campaign_id, access_key_hash, drawn_snapshot_item_ids, group_id)
             values (${c.id}, ${hash}, ${drawn}::uuid[], ${c.groupId})`;
    return {
      state: 'OK',
      campaignId: c.id,
      title: c.title,
      items: inOrder(pool, drawn),
      poolSize: pool.length,
      replacements: c.selectionMode === 'ZUFALL',
    };
  });
}

const inOrder = (items: PoolItem[], order: string[], extra = new Set<string>()) => {
  const byId = new Map(items.map((i) => [i.id, i]));
  return order.flatMap((id) => (byId.has(id) ? [toDto(byId.get(id)!, extra.has(id))] : []));
};

const replaceSchema = participantCodeSchema.extend({ snapshotItemId: z.uuid() });

export type ReplaceResult =
  | { state: 'OK'; item: SurveyItemDto }
  /** Für diese Frage wurde schon eine Ersatzfrage gezogen, oder der Pool ist ausgeschöpft. */
  | { state: 'NONE' }
  | { state: 'UNAVAILABLE' }
  | { state: 'ALREADY_PARTICIPATED' };

/**
 * Ersatzfrage bei „Betrifft mich nicht“ (16.4–16.7), nur bei zufälliger Auswahl: Wählt die Person bei einer Frage
 * „Betrifft mich nicht“, zieht der Server eine weitere, noch nicht gezogene Frage aus dem Pool –
 * bevorzugt mit demselben Hauptwert und derselben Perspektive, damit die Auswahl ausgewogen
 * bleibt. Je Frage höchstens einmal; insgesamt höchstens so viele wie Fragen je Person. Die
 * Ersatzfrage wird Teil der Sitzung und muss wie jede andere beantwortet werden.
 */
export async function drawReplacement(
  sql: Sql,
  token: string,
  body: unknown,
): Promise<ReplaceResult> {
  const { code, snapshotItemId } = replaceSchema.parse(body);
  return sql.begin(async (tx) => {
    const c = await campaignForToken(tx, token);
    if (c.status !== 'AKTIV') return { state: 'UNAVAILABLE' };
    const hash = participantHash(c.id, code);
    const [marker] = await tx`
      select 1 from participant_marker
      where campaign_id = ${c.id} and code_hash = ${hash} and status = 'TEILGENOMMEN'`;
    if (marker) return { state: 'ALREADY_PARTICIPATED' };
    // Fester Fragensatz (6.31): alle beantworten dieselben Fragen, keine Ersatzfragen
    if (c.selectionMode === 'ALLE') return { state: 'NONE' };
    const [session] = await tx<{ drawn: string[]; extra: string[]; replaced: string[] }[]>`
      select drawn_snapshot_item_ids as drawn, extra_snapshot_item_ids as extra,
             replaced_snapshot_item_ids as replaced
      from survey_session
      where campaign_id = ${c.id} and access_key_hash = ${hash}
      for update`;
    if (!session) {
      throw new AppError(
        409,
        'SESSION_MISSING',
        'Die Umfrage wurde in diesem Browser noch nicht geöffnet. Bitte laden Sie die Seite neu.',
      );
    }
    if (!session.drawn.includes(snapshotItemId)) {
      throw new AppError(422, 'ITEM_NOT_IN_SUBSET', 'Die Antwort enthält eine fremde Frage.');
    }
    const limit = c.itemsPerParticipant ?? 0;
    if (session.replaced.includes(snapshotItemId) || session.extra.length >= limit) {
      return { state: 'NONE' };
    }
    const pool = await activeItems(tx, c.id);
    const source = pool.find((i) => i.id === snapshotItemId);
    const drawn = new Set(session.drawn);
    const candidates = pool.filter((i) => !drawn.has(i.id));
    const tiers = [
      (i: PoolItem) =>
        i.primaryValueId === source?.primaryValueId && i.perspective === source?.perspective,
      (i: PoolItem) => i.primaryValueId === source?.primaryValueId,
      (i: PoolItem) => i.perspective === source?.perspective,
      () => true,
    ];
    const tier = tiers.map((f) => candidates.filter(f)).find((list) => list.length > 0);
    if (!tier) return { state: 'NONE' };
    const pick = tier[randomInt(0, tier.length)]!;
    await tx`
      update survey_session
      set drawn_snapshot_item_ids = array_append(drawn_snapshot_item_ids, ${pick.id}::uuid),
          extra_snapshot_item_ids = array_append(extra_snapshot_item_ids, ${pick.id}::uuid),
          replaced_snapshot_item_ids = array_append(replaced_snapshot_item_ids, ${snapshotItemId}::uuid)
      where campaign_id = ${c.id} and access_key_hash = ${hash}`;
    return { state: 'OK', item: toDto(pick, true) };
  });
}

const submitSchema = participantCodeSchema.extend(answerSubmissionSchema.shape);

/**
 * Speichert eine Antwort in einer Transaktion (8.6): Antwort ohne Verweise anlegen, Kennung als
 * „teilgenommen“ markieren, Sitzung löschen (7.19, 8.10, 8.14).
 */
export async function submitAnswer(
  sql: Sql,
  token: string,
  body: unknown,
): Promise<{ state: 'SUBMITTED' } | { state: 'UNAVAILABLE' } | { state: 'ALREADY_PARTICIPATED' }> {
  const input = submitSchema.parse(body);
  return sql.begin(async (tx) => {
    // Sperrt die Kampagne: fortlaufende Abgabenummer und keine doppelte Abgabe bei Nebenläufigkeit
    const c = await campaignForToken(tx, token, true);
    if (c.status !== 'AKTIV') return { state: 'UNAVAILABLE' };
    const hash = participantHash(c.id, input.code);
    const [marker] = await tx`
      select 1 from participant_marker
      where campaign_id = ${c.id} and code_hash = ${hash} and status = 'TEILGENOMMEN'`;
    if (marker) return { state: 'ALREADY_PARTICIPATED' };

    // Die Teilmenge kommt aus der Sitzung, nie vom Client (Design SurveyModule)
    // Der Kreis kommt aus der Sitzung: Wer zuerst einen anderen Link geöffnet hat, bleibt dort (17.2)
    const [session] = await tx<{ drawn: string[]; groupId: string | null }[]>`
      select drawn_snapshot_item_ids as drawn, group_id as "groupId" from survey_session
      where campaign_id = ${c.id} and access_key_hash = ${hash}`;
    if (!session) {
      throw new AppError(
        409,
        'SESSION_MISSING',
        'Die Umfrage wurde in diesem Browser noch nicht geöffnet. Bitte laden Sie die Seite neu.',
      );
    }
    const drawn = new Set(session.drawn);
    const required = await activeItems(tx, c.id, session.drawn);
    if (required.length === 0) return { state: 'UNAVAILABLE' };

    const answers = new Map<string, { rating: number | null; comment: string | null }>();
    for (const a of input.answers) {
      if (!drawn.has(a.snapshotItemId)) {
        throw new AppError(422, 'ITEM_NOT_IN_SUBSET', 'Die Antwort enthält eine fremde Frage.');
      }
      const comment = a.comment?.trim() ? a.comment.trim() : null;
      // `null` = „Betrifft mich nicht“ (15.1)
      answers.set(a.snapshotItemId, {
        rating: a.rating === null ? null : round2(a.rating),
        comment,
      });
    }
    const missing = required.filter((i) => !answers.has(i.id)).map((i) => i.id);
    if (missing.length > 0) {
      throw new AppError(
        422,
        'MISSING_RATINGS',
        `Bitte bewerten Sie noch ${missing.length === 1 ? 'eine Frage' : `${missing.length} Fragen`}.`,
        { missing },
      );
    }

    const [next] = await tx<{ seq: number }[]>`
      select coalesce(max(submission_seq), 0) + 1 as seq from participation
      where campaign_id = ${c.id}`;
    const seq = next!.seq;
    const [p] = await tx<{ id: string }[]>`
      insert into participation
        (campaign_id, submitted_on, submission_seq, drawn_snapshot_item_ids, group_id)
      values (${c.id}, current_date, ${seq}, ${session.drawn}::uuid[],
              ${session.groupId ?? c.groupId}) returning id`;
    const rows = [...answers].map(([snapshotItemId, a]) => ({
      participation_id: p!.id,
      snapshot_item_id: snapshotItemId,
      rating: a.rating,
      comment: a.comment,
    }));
    await tx`insert into answer_item ${tx(rows, 'participation_id', 'snapshot_item_id', 'rating', 'comment')}`;
    await tx`
      insert into participant_marker (campaign_id, code_hash, status)
      values (${c.id}, ${hash}, 'TEILGENOMMEN')
      on conflict (campaign_id, code_hash) do update set status = 'TEILGENOMMEN'`;
    await tx`delete from survey_session where campaign_id = ${c.id} and access_key_hash = ${hash}`;
    return { state: 'SUBMITTED' };
  });
}

/** Öffentliche Routen der Teilnahme – ohne Anmeldung, ohne personenbezogene Daten. */
export function surveyRouter(sql: () => Sql): Router {
  const r = Router();
  r.post('/survey/:token/open', async (req, res) => {
    res.json(await openSurvey(sql(), String(req.params.token), req.body));
  });
  r.post('/survey/:token/replace', async (req, res) => {
    res.json(await drawReplacement(sql(), String(req.params.token), req.body));
  });
  r.post('/survey/:token/submit', async (req, res) => {
    const result = await submitAnswer(sql(), String(req.params.token), req.body);
    res.status(result.state === 'SUBMITTED' ? 201 : 200).json(result);
  });
  return r;
}
