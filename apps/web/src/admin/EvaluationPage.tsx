import {
  CAMPAIGN_STATUS_LABELS,
  DISTRIBUTION_CLASS_LABELS,
  HISTOGRAM_BIN_WIDTH,
  PERSPECTIVE_GAP_HIGHLIGHT,
  PERSPECTIVE_LABELS,
  PERSPECTIVES,
  type CampaignEvaluation,
  type CampaignStatus,
  type Perspective,
  type PerspectiveCell,
  GAP_PAIRS,
  gapKey,
  type ValueEvaluation,
} from '@kb/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bar, BarChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../lib/api';
import { formatDate } from './CampaignsPage';
import {
  fmt,
  fmtSigned,
  PERSPECTIVE_COLORS,
  PerspectiveIcon,
  PerspectiveLegend,
  ScaleAxis,
  scalePct,
} from './evaluationUi';
import { firstError } from './ValuesPage';
import { useWorkspace } from './workspace';
import { intlLocale, t, tx, useT } from '../i18n';

interface EvaluationResponse {
  campaign: {
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    status: CampaignStatus;
    anonymityThreshold: number;
  };
  evaluation: CampaignEvaluation;
  groups: EvaluationGroup[];
  groupFilterAvailable: boolean;
  selectedGroupIds: string[];
}

interface EvaluationGroup {
  id: string;
  name: string;
  participations: number | null;
  belowThreshold: boolean;
}

/** Auswertung einer Kampagne auf Ebene der Werte und Perspektiven (Anforderung 10). */
export function EvaluationPage() {
  const t = useT();
  const { hasRole } = useWorkspace();
  const { id = '' } = useParams();
  // Leere Auswahl = alle Teilnehmerkreise gemeinsam (17.5)
  const [selected, setSelected] = useState<string[]>([]);
  const q = useQuery({
    queryKey: ['evaluation', id, selected],
    queryFn: () =>
      apiFetch<EvaluationResponse>(
        `/admin/campaigns/${id}/evaluation${selected.length ? `?groups=${selected.join(',')}` : ''}`,
      ),
    placeholderData: (prev) => prev,
  });
  if (q.isLoading) return <p className="muted">{t('Laden …')}</p>;
  if (q.error || !q.data) return <p className="error">{firstError(q.error)}</p>;
  const { campaign: c, evaluation: ev } = q.data;

  return (
    <section className="evaluation">
      <p className="small">
        {/* Mit „Auswertung lesen“ allein gibt es keinen Zugang zur Kampagne (19.6). */}
        {hasRole('KAMPAGNEN') && (
          <>
            <Link to={`/admin/kampagnen/${c.id}`}>{t('← Zur Kampagne')}</Link> ·{' '}
          </>
        )}
        <Link to="/admin/auswertung">{t('Alle Auswertungen')}</Link>
      </p>
      <div className="toolbar">
        <div>
          <span className="eyebrow">{t('Auswertung')}</span>
          <h1>{c.title}</h1>
          <p className="muted">
            {formatDate(c.startDate)} – {formatDate(c.endDate)} ·{' '}
            <span className={`badge campaign-${c.status}`}>
              {t(CAMPAIGN_STATUS_LABELS[c.status])}
            </span>
          </p>
        </div>
      </div>
      {q.data.groups.length > 1 && (
        <GroupFilter
          data={q.data}
          selected={selected}
          onChange={setSelected}
          loading={q.isFetching}
        />
      )}
      <EvaluationBody ev={ev} />
    </section>
  );
}

/** Auswahl der Teilnehmerkreise; nur bei Schutz vor Differenzbildung verfügbar (17.5, 17.6). */
function GroupFilter({
  data,
  selected,
  onChange,
  loading,
}: {
  data: EvaluationResponse;
  selected: string[];
  onChange: (ids: string[]) => void;
  loading: boolean;
}) {
  const t = useT();
  const threshold = data.campaign.anonymityThreshold;
  const active = new Set(selected);
  const all = selected.length === 0;
  const toggle = (id: string) => {
    const next = new Set(all ? [] : selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next.size === data.groups.length ? [] : [...next]);
  };
  const count = (g: EvaluationGroup) =>
    g.belowThreshold ? t('weniger als {n}', { n: threshold }) : String(g.participations ?? 0);

  return (
    <div className="panel">
      <h2>{t('Teilnehmerkreise')}</h2>
      {data.groupFilterAvailable ? (
        <div className="group-filter" aria-busy={loading}>
          <label>
            <input type="checkbox" checked={all} onChange={() => onChange([])} />
            {t('Alle gemeinsam')}
          </label>
          {data.groups.map((g) => (
            <label key={g.id}>
              <input
                type="checkbox"
                checked={!all && active.has(g.id)}
                onChange={() => toggle(g.id)}
              />
              {g.name} <span className="muted small">({count(g)})</span>
            </label>
          ))}
        </div>
      ) : (
        <>
          <p className="muted small">
            {data.groups.map((g) => `${g.name}: ${count(g)}`).join(' · ')}
          </p>
          <p className="info">
            {t(
              'Die Auswertung zeigt alle Teilnehmerkreise gemeinsam. Getrennt auswerten lässt sie sich erst, wenn jeder Kreis keine oder mindestens {n} Antworten hat – sonst liessen sich die Antworten eines kleinen Kreises aus der Differenz ablesen.',
              { n: threshold },
            )}
          </p>
        </>
      )}
    </div>
  );
}

function EvaluationBody({ ev }: { ev: CampaignEvaluation }) {
  const t = useT();
  switch (ev.state) {
    case 'ENTWURF':
      return (
        <p className="empty">
          {t(
            'Die Kampagne ist noch ein Entwurf. Eine Auswertung ist erst nach der Aktivierung verfügbar.',
          )}
        </p>
      );
    case 'KEINE_ANTWORTEN':
      return <p className="empty">{t('Es liegen noch keine Antworten vor.')}</p>;
    case 'UNTER_SCHWELLE':
      return (
        <div className="empty">
          <h2>{t('Noch zu wenige Antworten')}</h2>
          <p>
            {tx(
              'Abgegeben: {total} · Anonymitätsschwelle: {threshold}. Zum Schutz der Anonymität ist die Auswertung erst ab Erreichen der Schwelle verfügbar.',
              {
                total: <strong>{ev.totalParticipations}</strong>,
                threshold: <strong>{ev.threshold}</strong>,
              },
            )}
          </p>
        </div>
      );
  }

  return (
    <>
      {ev.provisional ? (
        <p className="info">
          <strong>{t('Vorläufige Zwischenauswertung.')}</strong>{' '}
          {t(
            'Einbezogen sind {included} von {total} abgegebenen Antworten – die Auswertung wächst in Schritten der Anonymitätsschwelle ({threshold}), damit einzelne Antworten nicht erkennbar werden.',
            {
              included: ev.includedParticipations,
              total: ev.totalParticipations,
              threshold: ev.threshold,
            },
          )}
        </p>
      ) : (
        <p className="info">
          <strong>{t('Endauswertung')}</strong>{' '}
          {t('mit {n} Antworten · Anonymitätsschwelle {threshold}', {
            n: ev.includedParticipations,
            threshold: ev.threshold,
          })}
        </p>
      )}
      {ev.noData ? (
        <p className="empty">
          {t('Keine Daten: Keine Bewertung trägt zu einem Unternehmenswert bei.')}
        </p>
      ) : (
        <>
          <Overview values={ev.values} />
          {ev.values.map((v) => (
            <ValueDetail key={v.valueId} value={v} threshold={ev.threshold} />
          ))}
        </>
      )}
      <div className="panel">
        <h2>{t('Deaktivierte Fragen')}</h2>
        {ev.deactivatedItems.length === 0 ? (
          <p className="muted">{t('In dieser Kampagne wurden keine Fragen deaktiviert.')}</p>
        ) : (
          <ul className="pool-list">
            {ev.deactivatedItems.map((d) => (
              <li key={d.snapshotItemId}>
                <span className="pool-text">{d.text}</span>
                <span className="muted small">
                  {t('deaktiviert am {date} · {n} Bewertungen ausgeschlossen', {
                    date: new Date(d.deactivatedAt).toLocaleString(intlLocale()),
                    n: d.excludedRatings,
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/** Anzahl „Betrifft mich nicht“ je Perspektive (15.4); verborgen unter der Schwelle. */
const naCount = (cell: PerspectiveCell): number | undefined => cell.notApplicableCount;

function NotApplicableNote({ cell }: { cell: PerspectiveCell }) {
  const n = naCount(cell);
  if (!n) return null;
  return <span className="eval-na">{t('{n}× „Betrifft mich nicht“', { n })}</span>;
}

const shownScore = (cell: PerspectiveCell) => (cell.shown ? cell.istScore : null);
const hiddenText = (cell: PerspectiveCell) =>
  cell.shown
    ? ''
    : cell.reason === 'ZU_WENIGE_ANTWORTEN'
      ? t('zu wenige Antworten')
      : t('keine Daten');

/** Übersicht aller Werte: alle Perspektiven je Wert auf der gemeinsamen Skala 0–5 (10.18). */
function Overview({ values }: { values: ValueEvaluation[] }) {
  const t = useT();
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>{t('Alle Werte im Überblick')}</h2>
        <PerspectiveLegend />
      </div>
      <p className="muted small">
        {t(
          'Ist-Score je Perspektive auf der Skala 0 (trifft überhaupt nicht zu) bis 5 (trifft voll zu), sortiert nach der Selbsteinschätzung.',
        )}
      </p>
      <div className="dotplot" role="img" aria-label={t('Ist-Scores aller Werte je Perspektive')}>
        {values.map((v) => (
          <div className="dotplot-row" key={v.valueId}>
            <a className="dotplot-label" href={`#wert-${v.valueId}`}>
              {v.name}
            </a>
            <div className="dotplot-track">
              {[0, 1, 2, 3, 4, 5].map((tick) => (
                <span key={tick} className="dotplot-grid" style={{ left: `${scalePct(tick)}%` }} />
              ))}
              {PERSPECTIVES.map((p) => {
                const s = shownScore(v.perspectives[p]);
                if (s === null) return null;
                return (
                  <span
                    key={p}
                    className="dotplot-mark"
                    style={{ left: `${scalePct(s)}%` }}
                    tabIndex={0}
                    data-tip={`${v.name} · ${t(PERSPECTIVE_LABELS[p])}: ${fmt(s)}`}
                  >
                    <PerspectiveIcon perspective={p} size={16} />
                  </span>
                );
              })}
            </div>
          </div>
        ))}
        <div className="dotplot-row">
          <span />
          <ScaleAxis />
        </div>
      </div>
      <details className="table-alt">
        <summary>{t('Als Tabelle anzeigen')}</summary>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('Wert')}</th>
              {PERSPECTIVES.map((p) => (
                <th scope="col" key={p}>
                  {t(PERSPECTIVE_LABELS[p])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {values.map((v) => (
              <tr key={v.valueId}>
                <th scope="row">{v.name}</th>
                {PERSPECTIVES.map((p) => {
                  const cell = v.perspectives[p];
                  return <td key={p}>{cell.shown ? fmt(cell.istScore) : hiddenText(cell)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Detail je Wert: Kennzahlen und Verteilung der Perspektiven, Differenzen, Kommentare. */
function ValueDetail({ value: v, threshold }: { value: ValueEvaluation; threshold: number }) {
  const t = useT();
  // Gleiche y-Skala für die drei Verteilungen eines Werts (10.16)
  const maxShare = Math.max(
    5,
    ...PERSPECTIVES.flatMap((p) => {
      const c = v.perspectives[p];
      return c.shown ? histogramShares(c.distribution).map((b) => b.share) : [];
    }),
  );
  const yMax = Math.ceil(maxShare / 5) * 5;

  return (
    <article className="panel value-eval" id={`wert-${v.valueId}`}>
      <h2>{v.name}</h2>
      <div className="persp-grid">
        {PERSPECTIVES.map((p) => (
          <PerspectiveTile key={p} perspective={p} cell={v.perspectives[p]} yMax={yMax} />
        ))}
      </div>
      <div className="gaps" aria-label={t('Perspektivdifferenzen')}>
        <span className="muted small">{t('Differenzen')}</span>
        {/* Nur Paare mit Daten auf beiden Seiten, z. B. ohne Leitung/GL in älteren Kampagnen */}
        {GAP_PAIRS.every(([a, b]) => v.gaps[gapKey(a, b)] == null) && (
          <span className="gap-chip">–</span>
        )}
        {GAP_PAIRS.map(([a, b]) => {
          const key = gapKey(a, b);
          const g = v.gaps[key];
          if (g == null) return null;
          const strong = Math.abs(g) >= PERSPECTIVE_GAP_HIGHLIGHT;
          return (
            <span key={key} className={`gap-chip${strong ? ' gap-strong' : ''}`}>
              {t(PERSPECTIVE_LABELS[a])} – {t(PERSPECTIVE_LABELS[b])}:{' '}
              <strong>{fmtSigned(g)}</strong>
              {strong && <span className="sr-only"> {t('(deutliche Differenz)')}</span>}
            </span>
          );
        })}
      </div>
      <details className="table-alt">
        <summary>{t('Kennzahlen als Tabelle')}</summary>
        <DistributionTable value={v} />
      </details>
      {v.comments.shown ? (
        <details className="comments">
          <summary>{t('Kommentare ({n})', { n: v.comments.items.length })}</summary>
          {v.comments.items.length === 0 ? (
            <p className="muted small">{t('Keine Kommentare.')}</p>
          ) : (
            <ul className="comment-list">
              {v.comments.items.map((c, i) => (
                <li key={i}>
                  <p className="comment-text">
                    {c.text}
                    {c.notApplicable && (
                      <span className="comment-na">{t('Betrifft mich nicht')}</span>
                    )}
                  </p>
                  <p className="comment-context">
                    <PerspectiveIcon perspective={c.perspective} size={12} />
                    <span>{t(PERSPECTIVE_LABELS[c.perspective])}</span>
                    <span aria-hidden="true">·</span>
                    <span className="comment-question">
                      {t('zu: {text}', { text: c.itemText })}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </details>
      ) : (
        <p className="muted small">
          {t('Kommentare: zu wenige Antworten (Schwelle {n}).', { n: threshold })}
        </p>
      )}
    </article>
  );
}

function PerspectiveTile({
  perspective: p,
  cell,
  yMax,
}: {
  perspective: Perspective;
  cell: PerspectiveCell;
  yMax: number;
}) {
  return (
    <div className="persp-tile">
      <div className="persp-tile-head">
        <PerspectiveIcon perspective={p} />
        <span>{t(PERSPECTIVE_LABELS[p])}</span>
      </div>
      {cell.shown ? (
        <>
          <div className="persp-score">{fmt(cell.istScore)}</div>
          <p className="muted small">
            {t('{ratings} Bewertungen · {people} Personen', {
              ratings: cell.ratingCount,
              people: cell.contributors,
            })}
            <br />
            {t('Median {median} · Streuung {sd}', {
              median: fmt(cell.distribution.median),
              sd: fmt(cell.distribution.stdDev),
            })}
          </p>
          <DistributionChart perspective={p} cell={cell} yMax={yMax} />
        </>
      ) : (
        <p className="persp-hidden">{hiddenText(cell)}</p>
      )}
      <NotApplicableNote cell={cell} />
    </div>
  );
}

/** Grenzen der fünf Verteilungsklassen auf der Skala (für Achse und Hintergrundbänder). */
const CLASS_EDGES = [0, 1, 2, 3, 4, 5];

/** Feinintervalle à 0,25 mit Anteil in Prozent (für Grafik und Tooltip). */
function histogramShares(d: { histogram: number[] }) {
  const n = d.histogram.reduce((a, b) => a + b, 0) || 1;
  return d.histogram.map((count, i) => {
    const from = i * HISTOGRAM_BIN_WIDTH;
    return {
      mid: Math.round((from + HISTOGRAM_BIN_WIDTH / 2) * 100) / 100,
      from,
      to: from + HISTOGRAM_BIN_WIDTH - 0.01,
      count,
      share: Math.round((count / n) * 1000) / 10,
    };
  });
}

/**
 * Verteilung der Teilnehmer-Scores in 20 Feinintervallen à 0,20 (10.16, 10.21). Die fünf
 * Verteilungsklassen liegen als abwechselnd getönte Bänder dahinter; je Klasse genau 4 Balken.
 */
function DistributionChart({
  perspective,
  cell,
  yMax,
}: {
  perspective: Perspective;
  cell: Extract<PerspectiveCell, { shown: true }>;
  yMax: number;
}) {
  const t = useT();
  const data = histogramShares(cell.distribution);
  return (
    <div className="dist-chart" aria-hidden="true">
      <ResponsiveContainer width="100%" height={150}>
        <BarChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: -18 }}
          barCategoryGap="12%"
        >
          {[1, 3].map((k) => (
            <ReferenceArea
              key={k}
              x1={CLASS_EDGES[k]}
              x2={CLASS_EDGES[k + 1]}
              fill="rgba(21,20,43,0.05)"
              stroke="none"
              ifOverflow="extendDomain"
            />
          ))}
          <XAxis
            dataKey="mid"
            type="number"
            domain={[0, 5]}
            ticks={CLASS_EDGES}
            tickFormatter={(v: number) => fmtTick(v)}
            tick={{ fontSize: 10, fill: 'rgba(21,20,43,0.6)' }}
            tickLine={false}
            axisLine={{ stroke: 'rgba(21,20,43,0.2)' }}
            allowDecimals
          />
          <YAxis
            domain={[0, yMax]}
            tickCount={3}
            tick={{ fontSize: 10, fill: 'rgba(21,20,43,0.6)' }}
            tickFormatter={(v: number) => `${v}%`}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: 'rgba(21,20,43,0.08)' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0]!.payload as (typeof data)[number];
              return (
                <div className="chart-tip">
                  <strong>
                    {fmt(d.from)}–{fmt(d.to)}
                  </strong>
                  <br />
                  {d.count} {d.count === 1 ? t('Person') : t('Personen')} ·{' '}
                  {d.share.toLocaleString(intlLocale())} %
                </div>
              );
            }}
          />
          <Bar
            dataKey="share"
            fill={PERSPECTIVE_COLORS[perspective]}
            radius={[2, 2, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const fmtTick = (v: number) => (Number.isInteger(v) ? String(v) : v.toLocaleString(intlLocale()));

function DistributionTable({ value: v }: { value: ValueEvaluation }) {
  const t = useT();
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">{t('Perspektive')}</th>
          <th scope="col">{t('Ist-Score')}</th>
          <th scope="col">{t('Bewertungen')}</th>
          <th scope="col">{t('Personen')}</th>
          <th scope="col">{t('Median')}</th>
          <th scope="col">{t('Streuung')}</th>
          <th scope="col">{t('Betrifft mich nicht')}</th>
          {DISTRIBUTION_CLASS_LABELS.map((l) => (
            <th scope="col" key={l}>
              {l}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {PERSPECTIVES.map((p) => {
          const c = v.perspectives[p];
          return (
            <tr key={p}>
              <th scope="row">{t(PERSPECTIVE_LABELS[p])}</th>
              {c.shown ? (
                <>
                  <td>{fmt(c.istScore)}</td>
                  <td>{c.ratingCount}</td>
                  <td>{c.contributors}</td>
                  <td>{fmt(c.distribution.median)}</td>
                  <td>{fmt(c.distribution.stdDev)}</td>
                  <td>{c.notApplicableCount}</td>
                  {c.distribution.classCounts.map((n, i) => (
                    <td key={i}>
                      {n} ({c.distribution.classShares[i]} %)
                    </td>
                  ))}
                </>
              ) : (
                <>
                  <td colSpan={5}>{hiddenText(c)}</td>
                  <td>{naCount(c) ?? '–'}</td>
                  <td colSpan={5} />
                </>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
