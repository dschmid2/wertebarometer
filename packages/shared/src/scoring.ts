/**
 * Ist-Score, Verteilung und Perspektivdifferenzen (Anforderung 9).
 * Alle Funktionen sind rein und ohne I/O, damit sie per Property-Based Testing geprüft werden können.
 */
import {
  DISTRIBUTION_CLASS_BOUNDS,
  PERSPECTIVES,
  type CampaignStatus,
  type Perspective,
} from './domain.js';
import { median, populationStdDev, round2 } from './math.js';

// ---------------------------------------------------------------------------
// Eingaben
// ---------------------------------------------------------------------------

export interface SnapshotAssignmentInput {
  valueId: string;
  weight: number;
}

export interface SnapshotItemInput {
  id: string;
  perspective: Perspective;
  /** `null` = aktiv; gesetzt = in der Kampagne deaktiviert. */
  deactivatedAt: Date | string | null;
  text?: string;
  assignments: readonly SnapshotAssignmentInput[];
}

export interface RatingInput {
  snapshotItemId: string;
  /** `null` = „Betrifft mich nicht“ (15.1): zählt als Antwort, nicht als Bewertung. */
  rating: number | null;
  comment?: string | null;
}

export interface ParticipationInput {
  id: string;
  submissionSeq: number;
  /** Teilnehmerkreis (17.2); fehlt er, gilt die Antwort als Teil eines einzigen Kreises. */
  groupId?: string | null;
  ratings: readonly RatingInput[];
}

export interface ValueRef {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// Antwortauswahl und Vorfilter
// ---------------------------------------------------------------------------

/**
 * Wählt die einbezogenen Antworten (Anforderung 9.1, 10.12):
 * Endauswertung alle, Zwischenauswertung die ersten ⌊n/t⌋·t in Abgabereihenfolge – und zwar je
 * Teilnehmerkreis. Die Gesamtsicht ist so stets die Vereinigung der Kreissichten; die Differenz
 * zweier Sichten umfasst immer ganze Stufen von mindestens t Antworten (17.6).
 */
export function selectIncludedParticipations<
  P extends { submissionSeq: number; groupId?: string | null },
>(participations: readonly P[], status: CampaignStatus, threshold: number): P[] {
  const sorted = [...participations].sort((a, b) => a.submissionSeq - b.submissionSeq);
  if (status === 'ABGESCHLOSSEN') return sorted;
  if (status !== 'AKTIV') return [];
  const byGroup = new Map<string, P[]>();
  for (const p of sorted) {
    const key = p.groupId ?? '';
    const list = byGroup.get(key);
    if (list) list.push(p);
    else byGroup.set(key, [p]);
  }
  const included = new Set<P>();
  for (const list of byGroup.values()) {
    const m = Math.floor(list.length / threshold) * threshold;
    for (const p of list.slice(0, m)) included.add(p);
  }
  return sorted.filter((p) => included.has(p));
}

export interface ScorableRating {
  participationId: string;
  item: SnapshotItemInput;
  /** `null` = „Betrifft mich nicht“ – trägt nicht zum Score bei (15.3). */
  rating: number | null;
  comment: string | null;
}

/** Behält nur Bewertungen nicht deaktivierter Items, unabhängig vom Abgabezeitpunkt (9.1, 9.5). */
export function selectScorableRatings(
  snapshotItems: readonly SnapshotItemInput[],
  participations: readonly ParticipationInput[],
): ScorableRating[] {
  const byId = new Map(snapshotItems.map((i) => [i.id, i]));
  const result: ScorableRating[] = [];
  for (const p of participations) {
    for (const r of p.ratings) {
      const item = byId.get(r.snapshotItemId);
      if (!item || item.deactivatedAt !== null) continue;
      result.push({ participationId: p.id, item, rating: r.rating, comment: r.comment ?? null });
    }
  }
  return result;
}

/** Anzahl der wegen Deaktivierung ausgeschlossenen Bewertungen eines Items (9.6). */
export function countExcludedRatings(
  snapshotItemId: string,
  participations: readonly ParticipationInput[],
): number {
  let n = 0;
  for (const p of participations)
    for (const r of p.ratings) if (r.snapshotItemId === snapshotItemId) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Ist-Score
// ---------------------------------------------------------------------------

export interface WeightedRating {
  weight: number;
  rating: number;
}

/**
 * Gewichteter Mittelwert Σ(w·r)/Σ(w), ungerundet. `null` = „keine Daten",
 * wenn keine Zuordnung mit Gewichtung > 0 beiträgt (9.2, 9.3).
 */
export function computeIstScoreRaw(contributions: readonly WeightedRating[]): number | null {
  let num = 0;
  let den = 0;
  for (const c of contributions) {
    if (c.weight <= 0) continue;
    num += c.weight * c.rating;
    den += c.weight;
  }
  return den > 0 ? num / den : null;
}

/** Ist-Score auf zwei Nachkommastellen gerundet (9.2). */
export function computeIstScore(contributions: readonly WeightedRating[]): number | null {
  const raw = computeIstScoreRaw(contributions);
  return raw === null ? null : round2(raw);
}

function weightFor(item: SnapshotItemInput, valueId: string): number {
  return item.assignments.find((a) => a.valueId === valueId)?.weight ?? 0;
}

/**
 * Beiträge eines Werts in einer Perspektive aus vorgefilterten Bewertungen. Antworten
 * „Betrifft mich nicht“ tragen nicht bei (15.3).
 */
export function contributionsFor(
  ratings: readonly ScorableRating[],
  valueId: string,
  perspective: Perspective,
): Array<WeightedRating & { participationId: string }> {
  const out: Array<WeightedRating & { participationId: string }> = [];
  for (const r of ratings) {
    if (r.rating === null || r.item.perspective !== perspective) continue;
    const weight = weightFor(r.item, valueId);
    if (weight <= 0) continue;
    out.push({ participationId: r.participationId, weight, rating: r.rating });
  }
  return out;
}

/**
 * Antworten „Betrifft mich nicht“ zu einem Wert in einer Perspektive (15.4): Anzahl der
 * Antworten und der Teilnahmen, von denen sie stammen.
 */
export function notApplicableFor(
  ratings: readonly ScorableRating[],
  valueId: string,
  perspective: Perspective,
): { count: number; participations: Set<string> } {
  const participations = new Set<string>();
  let count = 0;
  for (const r of ratings) {
    if (r.rating !== null || r.item.perspective !== perspective) continue;
    if (weightFor(r.item, valueId) <= 0) continue;
    count++;
    participations.add(r.participationId);
  }
  return { count, participations };
}

// ---------------------------------------------------------------------------
// Verteilung (9.8, 9.9)
// ---------------------------------------------------------------------------

/** Teilnehmer-Scores: je beitragender Antwort ein gewichteter Mittelwert. */
export function computeParticipantScores(
  contributions: ReadonlyArray<WeightedRating & { participationId: string }>,
): number[] {
  const groups = new Map<string, WeightedRating[]>();
  for (const c of contributions) {
    const list = groups.get(c.participationId) ?? [];
    list.push(c);
    groups.set(c.participationId, list);
  }
  const scores: number[] = [];
  for (const list of groups.values()) {
    const s = computeIstScoreRaw(list);
    if (s !== null) scores.push(s);
  }
  return scores;
}

/**
 * Index der Verteilungsklasse (0–4). Klassifiziert wird der auf zwei Stellen gerundete
 * Teilnehmer-Score, damit Rundungsfehler (1,7999…) nicht die Klasse verschieben.
 */
export function distributionClassOf(score: number): number {
  const s = round2(score);
  let idx = 0;
  for (const bound of DISTRIBUTION_CLASS_BOUNDS) if (s >= bound) idx++;
  return idx;
}

/** Breite der Feinintervalle der Verteilungsgrafik; jede Verteilungsklasse umfasst genau 4 davon. */
export const HISTOGRAM_BIN_WIDTH = 0.2;
export const HISTOGRAM_BINS = 20;

/**
 * Feinintervall (0–19) eines Teilnehmer-Scores: 1,00–1,19 → 0, …, 4,80–5,00 → 19. Gerechnet in
 * Hundertsteln des gerundeten Scores, damit die Grenzen exakt mit den Verteilungsklassen übereinstimmen.
 */
export function histogramBinOf(score: number): number {
  const hundredths = Math.round(round2(score) * 100);
  return Math.min(HISTOGRAM_BINS - 1, Math.max(0, Math.floor((hundredths - 100) / 20)));
}

export interface Distribution {
  classCounts: number[];
  classShares: number[];
  /** Teilnehmer je Feinintervall à 0,20 (20 Werte); summiert je 4 ergibt es `classCounts`. */
  histogram: number[];
  median: number;
  stdDev: number;
}

export function computeDistribution(participantScores: readonly number[]): Distribution | null {
  const n = participantScores.length;
  if (n === 0) return null;
  const classCounts = [0, 0, 0, 0, 0];
  const histogram = new Array<number>(HISTOGRAM_BINS).fill(0);
  for (const s of participantScores) {
    classCounts[distributionClassOf(s)]!++;
    histogram[histogramBinOf(s)]!++;
  }
  return {
    classCounts,
    classShares: classCounts.map((c) => Math.round((c / n) * 100)),
    histogram,
    median: round2(median(participantScores)),
    stdDev: round2(populationStdDev(participantScores)),
  };
}

// ---------------------------------------------------------------------------
// Perspektivdifferenzen (9.10)
// ---------------------------------------------------------------------------

/** Alle Paare von Perspektiven in fester Reihenfolge, z. B. `SELBST_TEAM` = Selbst − Team. */
export const GAP_PAIRS = PERSPECTIVES.flatMap((a, i) =>
  PERSPECTIVES.slice(i + 1).map((b) => [a, b] as const),
);
export type GapKey = `${Perspective}_${Perspective}`;
export const gapKey = (a: Perspective, b: Perspective) => `${a}_${b}` as GapKey;

/** Differenz je Paar (erste minus zweite Perspektive); fehlt eine Seite, `null`. */
export type PerspectiveGaps = Partial<Record<GapKey, number | null>>;

export function computePerspectiveGaps(raw: Record<Perspective, number | null>): PerspectiveGaps {
  const gaps: PerspectiveGaps = {};
  for (const [a, b] of GAP_PAIRS) {
    const x = raw[a];
    const y = raw[b];
    gaps[gapKey(a, b)] = x === null || y === null ? null : round2(x - y);
  }
  return gaps;
}

// ---------------------------------------------------------------------------
// Gesamtergebnis einer Kampagne (vor Anwendung der Anonymitätsschwelle)
// ---------------------------------------------------------------------------

export interface PerspectiveResult {
  istScoreRaw: number | null;
  istScore: number | null;
  ratingCount: number;
  contributors: number;
  distribution: Distribution | null;
  /** Antworten „Betrifft mich nicht“ und die Teilnahmen, von denen sie stammen (15.4). */
  notApplicableCount: number;
  notApplicableContributors: number;
}

export interface ValueResult {
  valueId: string;
  name: string;
  perspectives: Record<Perspective, PerspectiveResult>;
  gaps: PerspectiveGaps;
  /**
   * Teilnehmer, die zu mindestens einer Perspektive dieses Werts antworten (10.14) –
   * mit Bewertung oder „Betrifft mich nicht“ (15.5). Massgebend für die Kommentare.
   */
  contributorsAny: number;
  comments: ValueComment[];
}

/** Anonymer Freitextkommentar mit Kontext: Perspektive und Text der kommentierten Frage (10.3). */
export interface ValueComment {
  text: string;
  perspective: Perspective;
  itemText: string;
  /** Kommentar zu einer Antwort „Betrifft mich nicht“ (15.5). */
  notApplicable: boolean;
}

const PERSPECTIVE_ORDER = Object.fromEntries(PERSPECTIVES.map((p, i) => [p, i])) as Record<
  Perspective,
  number
>;

/**
 * Feste Reihenfolge nach Perspektive, Frage und Kommentartext – unabhängig von der Abgabe-
 * reihenfolge, damit sich Kommentare nicht einzelnen Teilnahmen zuordnen lassen.
 */
export function sortComments(comments: readonly ValueComment[]): ValueComment[] {
  return [...comments].sort(
    (a, b) =>
      PERSPECTIVE_ORDER[a.perspective] - PERSPECTIVE_ORDER[b.perspective] ||
      a.itemText.localeCompare(b.itemText, 'de', { numeric: true }) ||
      a.text.localeCompare(b.text, 'de', { numeric: true }),
  );
}

export interface DeactivatedItemResult {
  snapshotItemId: string;
  text: string;
  deactivatedAt: string;
  excludedRatings: number;
}

export interface CampaignResult {
  totalParticipations: number;
  includedParticipations: number;
  values: ValueResult[];
  deactivatedItems: DeactivatedItemResult[];
  /** Kampagnenweit „keine Daten" (9.4). */
  noData: boolean;
}

export function computeCampaignResult(input: {
  status: CampaignStatus;
  threshold: number;
  values: readonly ValueRef[];
  snapshotItems: readonly SnapshotItemInput[];
  participations: readonly ParticipationInput[];
}): CampaignResult {
  const included = selectIncludedParticipations(
    input.participations,
    input.status,
    input.threshold,
  );
  const scorable = selectScorableRatings(input.snapshotItems, included);

  const values: ValueResult[] = input.values.map((value) => {
    const perspectives = {} as Record<Perspective, PerspectiveResult>;
    const raw = {} as Record<Perspective, number | null>;
    const anyContributors = new Set<string>();
    for (const perspective of PERSPECTIVES) {
      const contributions = contributionsFor(scorable, value.id, perspective);
      const istScoreRaw = computeIstScoreRaw(contributions);
      const participantScores = computeParticipantScores(contributions);
      for (const c of contributions) anyContributors.add(c.participationId);
      const notApplicable = notApplicableFor(scorable, value.id, perspective);
      for (const id of notApplicable.participations) anyContributors.add(id);
      raw[perspective] = istScoreRaw;
      perspectives[perspective] = {
        istScoreRaw,
        istScore: istScoreRaw === null ? null : round2(istScoreRaw),
        ratingCount: contributions.length,
        contributors: participantScores.length,
        distribution: computeDistribution(participantScores),
        notApplicableCount: notApplicable.count,
        notApplicableContributors: notApplicable.participations.size,
      };
    }
    const comments = sortComments(
      scorable
        .filter((r) => r.comment && r.comment.trim() !== '' && weightFor(r.item, value.id) > 0)
        .map((r) => ({
          text: r.comment as string,
          perspective: r.item.perspective,
          itemText: r.item.text ?? '',
          notApplicable: r.rating === null,
        })),
    );
    return {
      valueId: value.id,
      name: value.name,
      perspectives,
      gaps: computePerspectiveGaps(raw),
      contributorsAny: anyContributors.size,
      comments,
    };
  });

  const deactivatedItems = input.snapshotItems
    .filter((i) => i.deactivatedAt !== null)
    .map((i) => ({
      snapshotItemId: i.id,
      text: i.text ?? '',
      deactivatedAt: new Date(i.deactivatedAt as string | Date).toISOString(),
      excludedRatings: countExcludedRatings(i.id, included),
    }));

  return {
    totalParticipations: input.participations.length,
    includedParticipations: included.length,
    values,
    deactivatedItems,
    noData: values.every((v) => PERSPECTIVES.every((p) => v.perspectives[p].istScoreRaw === null)),
  };
}
