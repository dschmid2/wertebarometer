/**
 * Auswertung einer Kampagne und Entwicklung über abgeschlossene Kampagnen (Anforderung 9 und 10).
 * Berechnet wird ausschliesslich mit den reinen Funktionen aus @kb/shared; an den Client geht nur
 * das Anzeigemodell nach Anwendung der Anonymitätsschwelle – unterdrückte Zahlen verlassen den
 * Server nicht.
 */
import {
  DEFAULT_LOCALE,
  type Locale,
  applyAnonymityThreshold,
  buildValueTrends,
  computeCampaignResult,
  type CampaignEvaluation,
  type CampaignStatus,
  type ParticipationInput,
  type Perspective,
  type SnapshotItemInput,
  type TrendResult,
} from '@kb/shared';
import { Router } from 'express';
import { localeOf } from '../http/locale.js';
import { orgId, requireRole } from '../auth/guard.js';
import type { Sql } from '../db/client.js';
import { notFound } from '../http/errors.js';

export interface CampaignEvaluationDto {
  campaign: {
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    status: CampaignStatus;
    anonymityThreshold: number;
  };
  evaluation: CampaignEvaluation;
  /** Teilnehmerkreise mit geschützter Anzahl (17.7). */
  groups: EvaluationGroupDto[];
  /**
   * Ob nach Kreisen gefiltert werden darf: nur wenn jeder Kreis 0 oder mindestens t Antworten
   * hat – sonst liesse sich ein kleiner Kreis als Differenz herausrechnen (17.6).
   */
  groupFilterAvailable: boolean;
  /** Tatsächlich ausgewertete Kreise; leer = alle. */
  selectedGroupIds: string[];
}

export interface EvaluationGroupDto {
  id: string;
  name: string;
  participations: number | null;
  belowThreshold: boolean;
}

interface CampaignHead {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  anonymityThreshold: number;
}

async function loadHeads(sql: Sql, org: string, filter: { id?: string; closedOnly?: boolean }) {
  return sql<CampaignHead[]>`
    select c.id, c.title, to_char(c.start_date, 'YYYY-MM-DD') as "startDate",
           to_char(c.end_date, 'YYYY-MM-DD') as "endDate", c.status,
           c.anonymity_threshold as "anonymityThreshold"
    from campaign c
    where c.organization_id = ${org}
      ${filter.id ? sql`and c.id = ${filter.id}` : sql``}
      ${filter.closedOnly ? sql`and c.status = 'ABGESCHLOSSEN'` : sql``}
    order by c.end_date, c.start_date`;
}

/**
 * Lädt Snapshot und Antworten einer Kampagne und berechnet das Anzeigemodell. Namen der Werte
 * und Fragetexte erscheinen in der gewünschten Sprache, sonst deutsch wie im Snapshot (13).
 */
async function evaluate(
  sql: Sql,
  head: CampaignHead,
  locale: Locale,
  groupIds: string[] = [],
): Promise<CampaignEvaluation> {
  if (head.status === 'ENTWURF') return { state: 'ENTWURF' };

  const items = await sql<
    {
      id: string;
      perspective: Perspective;
      deactivatedAt: Date | null;
      text: string;
      assignments: { valueId: string; valueName: string; weight: number }[];
    }[]
  >`
    select si.id, si.perspective, si.deactivated_at as "deactivatedAt",
           coalesce(nullif(i.translations -> ${locale} ->> 'text', ''), si.text) as text,
           coalesce(json_agg(json_build_object(
             'valueId', sa.value_id,
             'valueName', coalesce(nullif(v.translations -> ${locale} ->> 'name', ''), sa.value_name_at_snapshot),
             'weight', sa.weight
           )) filter (where sa.id is not null), '[]') as assignments
    from snapshot_item si
    join item i on i.id = si.item_version_id
    left join snapshot_assignment sa on sa.snapshot_item_id = si.id
    left join value v on v.id = sa.value_id
    where si.campaign_id = ${head.id}
    group by si.id, i.id`;

  const inGroups = groupIds.length > 0 ? sql`and p.group_id = any(${groupIds}::uuid[])` : sql``;
  const answers = await sql<
    {
      participationId: string;
      submissionSeq: number;
      snapshotItemId: string;
      rating: number | null;
      comment: string | null;
    }[]
  >`
    select p.id as "participationId", p.submission_seq as "submissionSeq",
           a.snapshot_item_id as "snapshotItemId", a.rating, a.comment
    from participation p
    join answer_item a on a.participation_id = p.id
    where p.campaign_id = ${head.id} ${inGroups}`;
  const all = await sql<{ id: string; submissionSeq: number; groupId: string | null }[]>`
    select id, submission_seq as "submissionSeq", group_id as "groupId" from participation p
    where p.campaign_id = ${head.id} ${inGroups}`;

  const values = new Map<string, string>();
  const snapshotItems: SnapshotItemInput[] = items.map((i) => {
    for (const a of i.assignments) if (!values.has(a.valueId)) values.set(a.valueId, a.valueName);
    return {
      id: i.id,
      perspective: i.perspective,
      deactivatedAt: i.deactivatedAt,
      text: i.text,
      assignments: i.assignments.map((a) => ({ valueId: a.valueId, weight: Number(a.weight) })),
    };
  });

  const byParticipation = new Map<
    string,
    ParticipationInput & { ratings: ParticipationInput['ratings'][number][] }
  >();
  // Auch Abgaben ohne Antworten zählen als Teilnahme.
  for (const s of all) byParticipation.set(s.id, { ...s, ratings: [] });
  for (const a of answers) {
    const p = byParticipation.get(a.participationId);
    if (!p) continue;
    p.ratings.push({
      snapshotItemId: a.snapshotItemId,
      rating: a.rating === null ? null : Number(a.rating),
      comment: a.comment,
    });
  }

  const result = computeCampaignResult({
    status: head.status,
    threshold: head.anonymityThreshold,
    values: [...values].map(([id, name]) => ({ id, name })),
    snapshotItems,
    participations: [...byParticipation.values()],
  });
  return applyAnonymityThreshold(head.status, head.anonymityThreshold, result);
}

export async function getCampaignEvaluation(
  sql: Sql,
  org: string,
  id: string,
  locale: Locale = DEFAULT_LOCALE,
  requestedGroupIds: string[] = [],
): Promise<CampaignEvaluationDto> {
  const [head] = await loadHeads(sql, org, { id });
  if (!head) throw notFound('Die Kampagne');
  const t = head.anonymityThreshold;
  const rows = await sql<{ id: string; name: string; n: number }[]>`
    select g.id, g.name, (select count(*) from participation p where p.group_id = g.id)::int as n
    from campaign_group g where g.campaign_id = ${head.id}
    order by g.created_at, g.name`;
  const groups = rows.map((g) => {
    const below = g.n > 0 && g.n < t;
    return { id: g.id, name: g.name, participations: below ? null : g.n, belowThreshold: below };
  });
  const groupFilterAvailable = rows.length > 1 && rows.every((g) => g.n === 0 || g.n >= t);
  const known = new Set(rows.map((g) => g.id));
  let selected = groupFilterAvailable ? requestedGroupIds.filter((g) => known.has(g)) : [];
  // Alle Kreise gewählt = kein Filter
  if (selected.length === rows.length) selected = [];
  return {
    campaign: head,
    evaluation: await evaluate(sql, head, locale, selected),
    groups,
    groupFilterAvailable,
    selectedGroupIds: selected,
  };
}

/** Verlauf aller Werte über die abgeschlossenen Kampagnen der Unternehmung (10.4, 10.15). */
export async function getValueTrends(
  sql: Sql,
  org: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<TrendResult> {
  const heads = await loadHeads(sql, org, { closedOnly: true });
  const evaluated = [];
  for (const h of heads) evaluated.push({ ...h, evaluation: await evaluate(sql, h, locale) });
  const current = await sql<{ id: string; name: string }[]>`
    select id, coalesce(nullif(translations -> ${locale} ->> 'name', ''), name) as name
    from value where organization_id = ${org}`;
  return buildValueTrends(evaluated, new Map(current.map((v) => [v.id, v.name])));
}

export function evaluationRouter(sql: () => Sql): Router {
  const r = Router();
  // „Auswertung lesen“; Kampagnen und Administration umfassen diese Rolle (19.6).
  const role = requireRole('AUSWERTUNG');
  r.get('/campaigns/:id/evaluation', role, async (req, res) => {
    const raw = typeof req.query.groups === 'string' ? req.query.groups : '';
    const groups = raw
      .split(',')
      .map((g) => g.trim())
      .filter((g) => /^[0-9a-f-]{36}$/i.test(g));
    res.json(
      await getCampaignEvaluation(sql(), orgId(req), String(req.params.id), localeOf(req), groups),
    );
  });
  r.get('/evaluation/trends', role, async (req, res) => {
    res.json(await getValueTrends(sql(), orgId(req), localeOf(req)));
  });
  return r;
}
