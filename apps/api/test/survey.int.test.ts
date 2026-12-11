import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Sql } from '../src/db/client.js';
import { participantHash } from '../src/modules/survey.js';
import { createTestDb, TEST_DATABASE_URL, truncateAll } from './db.js';

const ADMIN = { userId: '00000000-0000-4000-8000-00000000b001', email: 'admin@example.org' };
const ORG = '00000000-0000-4000-8000-0000000000cc';
const HDR = { Authorization: 'Bearer admin', 'X-Organization-Id': ORG };
const CODE_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const CODE_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe.skipIf(!TEST_DATABASE_URL)('Umfrage-Link und Teilnahme (Anforderung 7 und 8)', () => {
  let sql: Sql;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    sql = await createTestDb();
    app = createApp({
      sql: () => sql,
      auth: {
        name: 'test',
        verifyToken: async (t) => (t === 'admin' ? ADMIN : null),
        directory: { findByEmail: async () => null, invite: async () => null },
      },
    });
  });
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await truncateAll(sql);
    await sql`insert into organization (id, name) values (${ORG}, 'Gamma AG')`;
    await sql`insert into organization_member (organization_id, user_id, email, roles)
              values (${ORG}, ${ADMIN.userId}, ${ADMIN.email}, ${['ADMIN', 'WERTE', 'KAMPAGNEN']})`;
  });

  const admin = {
    get: (url: string) => request(app).get(url).set(HDR),
    post: (url: string, body: object = {}) => request(app).post(url).set(HDR).send(body),
    put: (url: string, body: object) => request(app).put(url).set(HDR).send(body),
  };
  /** Neuer Teilnehmerkreis; liefert den Token seines Links. */
  async function newLink(campaignId: string, name = 'Alle Teilnehmenden') {
    const res = await admin.post(`/api/admin/campaigns/${campaignId}/groups`, { name });
    const g = (res.body as { name: string; link: { token: string } | null }[]).find(
      (x) => x.name === name,
    );
    return g!.link!.token;
  }
  const open = (token: string, code = CODE_A) =>
    request(app).post(`/api/public/survey/${token}/open`).send({ code });
  const submit = (token: string, answers: object[], code = CODE_A) =>
    request(app).post(`/api/public/survey/${token}/submit`).send({ code, answers });

  /** Aktive Kampagne mit 5 Fragen im Pool, 3 je Person, Schwelle 3. */
  async function activeCampaign() {
    const v = (await admin.post('/api/admin/values', { name: 'Vertrauen', description: '' })).body
      .id;
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const it = await admin.post('/api/admin/items', {
        text: `Frage ${i + 1}`,
        itemType: 'FRAGE',
        perspective: (['SELBST', 'TEAM', 'FUEHRUNG'] as const)[i % 3],
        assignments: [{ valueId: v, weight: 100 }],
      });
      await admin.post(`/api/admin/items/${it.body.id}/approve`);
      ids.push(it.body.id);
    }
    const settings = { title: 'Frühling', startDate: '2026-12-01', endDate: '2026-12-20' };
    const c = (await admin.post('/api/admin/campaigns', settings)).body;
    await admin.put(`/api/admin/campaigns/${c.id}/pool`, { itemIds: ids });
    await admin.put(`/api/admin/campaigns/${c.id}`, {
      ...settings,
      itemsPerParticipant: 3,
      anonymityThreshold: 3,
      selectionMode: 'ZUFALL',
    });
    await admin.post(`/api/admin/campaigns/${c.id}/activate`);
    return c.id as string;
  }

  it('erzeugt nur für aktive Kampagnen Links je Teilnehmerkreis und ersetzt sie (7.2, 7.15, 17.1)', async () => {
    const draft = (
      await admin.post('/api/admin/campaigns', {
        title: 'Entwurf',
        startDate: '2026-12-01',
        endDate: '2026-12-20',
      })
    ).body;
    expect(
      (await admin.post(`/api/admin/campaigns/${draft.id}/groups`, { name: 'Intern' })).body.code,
    ).toBe('CAMPAIGN_NOT_ACTIVE');
    const id = await activeCampaign();
    expect((await admin.get(`/api/admin/campaigns/${id}/groups`)).body).toEqual([]);
    const first = await newLink(id, 'Intern');
    expect(first).toMatch(/^[A-Za-z0-9_-]{24}$/);
    const ext = await newLink(id, 'Extern');
    expect(ext).not.toBe(first);
    const dup = await admin.post(`/api/admin/campaigns/${id}/groups`, { name: ' intern ' });
    expect(dup.body.code).toBe('DUPLICATE_GROUP');
    const groups = (await admin.get(`/api/admin/campaigns/${id}/groups`)).body as {
      id: string;
      name: string;
      link: { token: string };
    }[];
    expect(groups.map((g) => g.name)).toEqual(['Intern', 'Extern']);
    expect((await open(first)).body.state).toBe('OK');

    const intern = groups[0]!.id;
    const replaced = (await admin.post(`/api/admin/campaigns/${id}/groups/${intern}/link`))
      .body as { id: string; link: { token: string } }[];
    const second = replaced.find((g) => g.id === intern)!.link.token;
    expect(second).not.toBe(first);
    const old = await open(first);
    expect(old.status).toBe(404);
    expect(old.body.code).toBe('INVALID_LINK');
    expect((await open('gibt-es-nicht')).body.code).toBe('INVALID_LINK');
    // Teilnahmekennung gilt je Kampagne, unabhängig vom Link (7.17)
    expect((await open(second)).body.state).toBe('OK');

    // Umbenennen und Deaktivieren
    const renamed = await admin.put(`/api/admin/campaigns/${id}/groups/${intern}`, {
      name: 'Mitarbeitende',
    });
    expect(renamed.body[0].name).toBe('Mitarbeitende');
    const revoked = await request(app)
      .delete(`/api/admin/campaigns/${id}/groups/${intern}/link`)
      .set(HDR);
    expect(revoked.body[0].link).toBeNull();
    expect((await open(second)).body.code).toBe('INVALID_LINK');
    expect((await open(ext, CODE_B)).body.state).toBe('OK');
  });

  it('zieht beim ersten Öffnen eine Teilmenge und liefert danach dieselbe (8.1, 8.11)', async () => {
    const id = await activeCampaign();
    const token = await newLink(id);
    const a1 = (await open(token)).body;
    expect(a1.items).toHaveLength(3);
    expect(a1.items[0]).toHaveProperty('perspective');
    const a2 = (await open(token)).body;
    expect(a2.items.map((i: { id: string }) => i.id)).toEqual(
      a1.items.map((i: { id: string }) => i.id),
    );
    // Öffnen speichert keine Antwort (8.13)
    expect((await sql`select count(*)::int as n from participation`)[0]!.n).toBe(0);
    // Deaktiviertes Item wird beim erneuten Öffnen weggelassen und nicht ersetzt (8.11)
    await sql`update snapshot_item set deactivated_at = now() where id = ${a1.items[0].id}`;
    expect((await open(token)).body.items).toHaveLength(2);
  });

  it('verlangt alle Bewertungen, speichert anonym und verhindert Mehrfachabgabe (8.5–8.10)', async () => {
    const id = await activeCampaign();
    const token = await newLink(id);
    const items = (await open(token)).body.items as { id: string }[];

    const missing = await submit(token, [{ snapshotItemId: items[0]!.id, rating: 3 }]);
    expect(missing.status).toBe(422);
    expect(missing.body.code).toBe('MISSING_RATINGS');
    expect(missing.body.fieldErrors.missing.sort()).toEqual([items[1]!.id, items[2]!.id].sort());

    const range = await submit(
      token,
      items.map((i) => ({ snapshotItemId: i.id, rating: 5.5 })),
    );
    expect(range.status).toBe(422);
    expect(Object.keys(range.body.fieldErrors)[0]).toMatch(/^answers\.\d+\.rating$/);

    const negative = await submit(
      token,
      items.map((i) => ({ snapshotItemId: i.id, rating: -0.01 })),
    );
    expect(negative.status).toBe(422);

    const ok = await submit(token, [
      { snapshotItemId: items[0]!.id, rating: 4.256, comment: '  Gutes Beispiel  ' },
      { snapshotItemId: items[1]!.id, rating: 0 },
      { snapshotItemId: items[2]!.id, rating: 5, comment: '' },
    ]);
    expect(ok.status).toBe(201);
    expect(ok.body.state).toBe('SUBMITTED');

    const answers = await sql<{ rating: number; comment: string | null }[]>`
      select rating, comment from answer_item order by rating`;
    expect(answers).toEqual([
      { rating: 0, comment: null },
      { rating: 4.26, comment: 'Gutes Beispiel' },
      { rating: 5, comment: null },
    ]);
    // Antwort ohne Verweis auf Kennung/Link – nur Kreis und Kalendertag (7.19, 17.2)
    const cols = await sql<{ column_name: string }[]>`
      select column_name from information_schema.columns where table_name = 'participation'`;
    expect(cols.map((c) => c.column_name).sort()).toEqual(
      [
        'campaign_id',
        'drawn_snapshot_item_ids',
        'group_id',
        'id',
        'submission_seq',
        'submitted_on',
      ].sort(),
    );
    // Kennung nur als Hash, Sitzung gelöscht (8.14)
    const [marker] = await sql`select code_hash, status from participant_marker`;
    expect(marker).toEqual({ code_hash: participantHash(id, CODE_A), status: 'TEILGENOMMEN' });
    expect(JSON.stringify(await sql`select * from participant_marker`)).not.toContain(CODE_A);
    expect((await sql`select count(*)::int as n from survey_session`)[0]!.n).toBe(0);

    // Zweite Abgabe und erneutes Öffnen werden erkannt (7.4, 8.10)
    expect((await open(token)).body.state).toBe('ALREADY_PARTICIPATED');
    expect((await submit(token, [])).body.state).toBe('ALREADY_PARTICIPATED');
    // Ein anderer Browser kann teilnehmen; Abgabenummern laufen fortlaufend
    const itemsB = (await open(token, CODE_B)).body.items as { id: string }[];
    await submit(
      token,
      itemsB.map((i) => ({ snapshotItemId: i.id, rating: 3 })),
      CODE_B,
    );
    const seqs = await sql`select submission_seq from participation order by submission_seq`;
    expect(seqs.map((r) => r.submission_seq)).toEqual([1, 2]);
  });

  it('akzeptiert „Betrifft mich nicht“ als Antwort ohne Bewertung (15.1–15.5)', async () => {
    const id = await activeCampaign();
    const token = await newLink(id);
    const codes = [CODE_A, CODE_B, 'cccccccccccccccccccccccccccccccc'];
    for (const code of codes) {
      const items = (await open(token, code)).body.items as { id: string }[];
      const res = await submit(
        token,
        items.map((i, k) =>
          k === 0
            ? { snapshotItemId: i.id, rating: null, comment: 'passt nicht' }
            : { snapshotItemId: i.id, rating: null },
        ),
        code,
      );
      expect(res.status).toBe(201);
    }
    const [row] =
      await sql`select count(*)::int as n, count(rating)::int as rated from answer_item`;
    expect(row).toEqual({ n: 9, rated: 0 });

    await admin.post(`/api/admin/campaigns/${id}/close`);
    const ev = (await admin.get(`/api/admin/campaigns/${id}/evaluation`)).body.evaluation;
    expect(ev.state).toBe('OK');
    expect(ev.totalParticipations).toBe(3);
    const cells = Object.values(ev.values[0].perspectives) as {
      shown: boolean;
      notApplicableCount?: number;
    }[];
    // Ohne Bewertung keine Scores; N/A zählt nur, wo die Schwelle (3) erreicht ist.
    expect(cells.every((c) => !c.shown)).toBe(true);
    const total = cells.reduce((a, c) => a + (c.notApplicableCount ?? 0), 0);
    expect(total).toBeLessThanOrEqual(9);
    expect(ev.values[0].comments.items).toHaveLength(3);
    expect(
      ev.values[0].comments.items.every((c: { notApplicable: boolean }) => c.notApplicable),
    ).toBe(true);
  });

  it('zieht bei „Betrifft mich nicht“ je Frage einmal eine Ersatzfrage (16.4–16.7)', async () => {
    const id = await activeCampaign();
    const token = await newLink(id);
    const replace = (snapshotItemId: string, code = CODE_A) =>
      request(app).post(`/api/public/survey/${token}/replace`).send({ code, snapshotItemId });
    const items = (await open(token)).body.items as { id: string }[];
    const ids = items.map((i) => i.id);

    const r1 = await replace(ids[0]!);
    expect(r1.body.state).toBe('OK');
    expect(r1.body.item.extra).toBe(true);
    expect(ids).not.toContain(r1.body.item.id);
    // Dieselbe Frage löst keine zweite Ersatzfrage aus
    expect((await replace(ids[0]!)).body).toEqual({ state: 'NONE' });
    // Pool mit 5 Fragen: nach zwei Ersatzfragen ausgeschöpft
    const r2 = await replace(ids[1]!);
    expect(r2.body.state).toBe('OK');
    expect((await replace(ids[2]!)).body).toEqual({ state: 'NONE' });
    // Ohne eigene Sitzung abgelehnt
    expect((await replace(r1.body.item.id, CODE_B)).status).toBe(409);

    // Erneutes Öffnen liefert die Ersatzfragen mit Kennzeichen
    const reopened = (await open(token)).body.items as { id: string; extra?: boolean }[];
    expect(reopened).toHaveLength(5);
    expect(reopened.filter((i) => i.extra).map((i) => i.id)).toEqual([
      r1.body.item.id,
      r2.body.item.id,
    ]);

    // Ersatzfragen müssen beantwortet werden
    const partial = await submit(
      token,
      ids.map((sid, k) => ({ snapshotItemId: sid, rating: k < 2 ? null : 4 })),
    );
    expect(partial.status).toBe(422);
    expect(partial.body.fieldErrors.missing.sort()).toEqual(
      [r1.body.item.id, r2.body.item.id].sort(),
    );
    const ok = await submit(
      token,
      reopened.map((i, k) => ({ snapshotItemId: i.id, rating: k < 2 ? null : 4 })),
    );
    expect(ok.status).toBe(201);
    const [p] = await sql`select cardinality(drawn_snapshot_item_ids)::int as n from participation`;
    expect(p!.n).toBe(5);
    expect((await sql`select count(*)::int as n from survey_session`)[0]!.n).toBe(0);
  });

  it('Standard: alle beantworten alle Fragen des Pools, ohne Ersatzfragen (6.31)', async () => {
    const v = (await admin.post('/api/admin/values', { name: 'Mut', description: '' })).body.id;
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const it = await admin.post('/api/admin/items', {
        text: `Fest ${i + 1}`,
        itemType: 'FRAGE',
        perspective: 'SELBST',
        assignments: [{ valueId: v, weight: 100 }],
      });
      await admin.post(`/api/admin/items/${it.body.id}/approve`);
      ids.push(it.body.id);
    }
    const settings = { title: 'Fest', startDate: '2026-12-01', endDate: '2026-12-20' };
    const c = (await admin.post('/api/admin/campaigns', settings)).body;
    expect(c.selectionMode).toBe('ALLE');
    await admin.put(`/api/admin/campaigns/${c.id}/pool`, { itemIds: ids });
    // Fragen je Person braucht es nicht: die Aktivierung setzt sie auf die Poolgrösse
    await admin.put(`/api/admin/campaigns/${c.id}`, {
      ...settings,
      itemsPerParticipant: null,
      anonymityThreshold: 3,
    });
    const act = await admin.post(`/api/admin/campaigns/${c.id}/activate`);
    expect(act.status).toBe(200);
    expect(act.body.itemsPerParticipant).toBe(4);
    const token = await newLink(c.id);
    const a = (await open(token)).body;
    expect(a.items).toHaveLength(4);
    expect(a.replacements).toBe(false);
    const b = (await open(token, CODE_B)).body;
    expect(new Set(b.items.map((i: { id: string }) => i.id))).toEqual(
      new Set(a.items.map((i: { id: string }) => i.id)),
    );
    const replace = await request(app)
      .post(`/api/public/survey/${token}/replace`)
      .send({ code: CODE_A, snapshotItemId: a.items[0].id });
    expect(replace.body).toEqual({ state: 'NONE' });
  });

  it('speichert die erwarteten Teilnehmenden einer Kampagne (16.1)', async () => {
    const settings = { title: 'Winter', startDate: '2026-12-01', endDate: '2026-12-20' };
    const c = (await admin.post('/api/admin/campaigns', settings)).body;
    const put = (expectedParticipants: unknown) =>
      admin.put(`/api/admin/campaigns/${c.id}`, {
        ...settings,
        itemsPerParticipant: null,
        anonymityThreshold: 5,
        expectedParticipants,
      });
    expect((await put(12)).body.expectedParticipants).toBe(12);
    expect((await put(0)).status).toBe(422);
    expect((await put(null)).body.expectedParticipants).toBeNull();
  });

  it('meldet bei nicht aktiver Kampagne einheitlich „nicht verfügbar" (7.11, 7.12, 8.8)', async () => {
    const id = await activeCampaign();
    const token = await newLink(id);
    const items = (await open(token)).body.items as { id: string }[];
    // Alle gezogenen Items deaktiviert → Absenden abgelehnt, nichts gespeichert
    await sql`update snapshot_item set deactivated_at = now() where id = any(${items.map((i) => i.id)}::uuid[])`;
    expect(
      (
        await submit(
          token,
          items.map((i) => ({ snapshotItemId: i.id, rating: 3 })),
        )
      ).body.state,
    ).toBe('UNAVAILABLE');
    expect((await open(token)).body.state).toBe('UNAVAILABLE');
    expect((await sql`select count(*)::int as n from participation`)[0]!.n).toBe(0);
    await admin.post(`/api/admin/campaigns/${id}/close`);
    expect((await open(token, CODE_B)).body).toEqual({ state: 'UNAVAILABLE' });
  });

  it('nimmt bei archivierter Unternehmung keine Antworten an (19.7)', async () => {
    const id = await activeCampaign();
    const token = await newLink(id);
    expect((await open(token)).body.state).toBe('OK');
    await sql`update organization set archived_at = now()`;
    expect((await open(token, CODE_B)).body).toEqual({ state: 'UNAVAILABLE' });
  });

  it('zieht ausgewogen je Wert und Perspektive und nennt die Zahl verfügbarer Fragen (8.18, 8.19)', async () => {
    const values: string[] = [];
    for (const name of ['Mut', 'Respekt', 'Klarheit']) {
      values.push((await admin.post('/api/admin/values', { name, description: '' })).body.id);
    }
    const ids: string[] = [];
    const valueOf = new Map<string, string>();
    for (const [vi, v] of values.entries()) {
      // Ungleich grosse Wertebestände: 12, 6 und 3 Fragen
      const n = [12, 6, 3][vi]!;
      for (let i = 0; i < n; i++) {
        const it = await admin.post('/api/admin/items', {
          text: `W${vi}-F${i}`,
          itemType: 'FRAGE',
          perspective: (['SELBST', 'TEAM', 'FUEHRUNG'] as const)[i % 3],
          // Nebenwert mit kleinerer Gewichtung zählt nicht als Hauptwert
          assignments: [
            { valueId: v, weight: 80 },
            { valueId: values[(vi + 1) % 3] ?? values[0]!, weight: 20 },
          ].filter((a, idx, arr) => arr.findIndex((b) => b.valueId === a.valueId) === idx),
        });
        await admin.post(`/api/admin/items/${it.body.id}/approve`);
        ids.push(it.body.id);
        valueOf.set(`W${vi}-F${i}`, v);
      }
    }
    const settings = { title: 'Balance', startDate: '2026-12-01', endDate: '2026-12-20' };
    const c = (await admin.post('/api/admin/campaigns', settings)).body;
    await admin.put(`/api/admin/campaigns/${c.id}/pool`, { itemIds: ids });
    await admin.put(`/api/admin/campaigns/${c.id}`, {
      ...settings,
      itemsPerParticipant: 9,
      anonymityThreshold: 3,
      selectionMode: 'ZUFALL',
    });
    await admin.post(`/api/admin/campaigns/${c.id}/activate`);
    const token = await newLink(c.id);

    for (let run = 0; run < 8; run++) {
      const code = `${'c'.repeat(30)}${run.toString().padStart(2, '0')}`;
      const res = (await open(token, code)).body;
      expect(res.poolSize).toBe(21);
      expect(res.items).toHaveLength(9);
      expect(res.items[0]).not.toHaveProperty('primaryValueId');
      const perValue = new Map<string, number>();
      for (const it of res.items as { text: string }[]) {
        const v = valueOf.get(it.text)!;
        perValue.set(v, (perValue.get(v) ?? 0) + 1);
      }
      // 9 Plätze auf 3 Werte: je 3 (der kleinste Wert hat genau 3 Fragen)
      expect(values.map((v) => perValue.get(v) ?? 0)).toEqual([3, 3, 3]);
    }
  });

  it('ordnet Antworten dem Kreis zu und filtert die Auswertung nur mit Differenzschutz (17.2–17.7)', async () => {
    const id = await activeCampaign();
    const intern = await newLink(id, 'Intern');
    const extern = await newLink(id, 'Extern');
    const groups = (await admin.get(`/api/admin/campaigns/${id}/groups`)).body as {
      id: string;
      name: string;
    }[];
    const [gi, ge] = [groups[0]!.id, groups[1]!.id];
    const code = (n: number) => String(n).padStart(32, '0');
    const take = async (token: string, n: number, rating: number) => {
      const items = (await open(token, code(n))).body.items as { id: string }[];
      await submit(
        token,
        items.map((i) => ({ snapshotItemId: i.id, rating })),
        code(n),
      );
    };
    // Wer zuerst „Intern“ öffnet, bleibt in diesem Kreis – auch über den anderen Link (17.2)
    await open(intern, code(1));
    await take(extern, 1, 5);
    for (const n of [2, 3]) await take(intern, n, 5);
    await take(extern, 4, 1);
    const byGroup = await sql<{ group_id: string; n: number }[]>`
      select group_id, count(*)::int as n from participation group by group_id`;
    expect(Object.fromEntries(byGroup.map((r) => [r.group_id, r.n]))).toEqual({ [gi]: 3, [ge]: 1 });

    // Extern liegt unter der Schwelle 3: kein Filter, Anzahl nur als „unter der Schwelle“ (17.6, 17.7)
    let res = (await admin.get(`/api/admin/campaigns/${id}/evaluation?groups=${gi}`)).body;
    expect(res.groupFilterAvailable).toBe(false);
    expect(res.selectedGroupIds).toEqual([]);
    expect(res.groups).toEqual([
      { id: gi, name: 'Intern', participations: 3, belowThreshold: false },
      { id: ge, name: 'Extern', participations: null, belowThreshold: true },
    ]);
    // Zwischenauswertung in Stufen je Kreis: nur die 3 internen Antworten zählen (17.6)
    expect(res.evaluation.state).toBe('OK');
    expect(res.evaluation.includedParticipations).toBe(3);

    for (const n of [5, 6]) await take(extern, n, 1);
    res = (await admin.get(`/api/admin/campaigns/${id}/evaluation?groups=${ge}`)).body;
    expect(res.groupFilterAvailable).toBe(true);
    expect(res.selectedGroupIds).toEqual([ge]);
    expect(res.evaluation.totalParticipations).toBe(3);
    const score = (r: typeof res) =>
      (Object.values(r.evaluation.values[0].perspectives) as { istScore: number | null }[]).find(
        (c) => c.istScore !== null,
      )?.istScore;
    expect(score(res)).toBe(1);
    const internOnly = (await admin.get(`/api/admin/campaigns/${id}/evaluation?groups=${gi}`)).body;
    expect(score(internOnly)).toBe(5);
    // Beide Kreise gewählt = gesamt
    const both = (await admin.get(`/api/admin/campaigns/${id}/evaluation?groups=${gi},${ge}`)).body;
    expect(both.selectedGroupIds).toEqual([]);
    expect(both.evaluation.totalParticipations).toBe(6);
  });

  it('verlangt für die Link-Verwaltung die Rolle Kampagnen-Administration', async () => {
    const id = await activeCampaign();
    await sql`update organization_member set roles = ${['WERTE']} where user_id = ${ADMIN.userId}`;
    expect((await admin.post(`/api/admin/campaigns/${id}/groups`, { name: 'X' })).status).toBe(403);
  });
});
