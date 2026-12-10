-- Teilnehmerkreise (Anforderung 17): Eine Kampagne kann mehrere Umfrage-Links haben, je einen
-- pro Teilnehmerkreis (z. B. „Intern“, „Extern“). Die Antwort verweist nur auf den Kreis, nie
-- auf Link, Token oder Teilnahmekennung (7.19); ersetzt man einen Link, bleibt der Kreis.
create table campaign_group (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaign (id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now(),
  constraint campaign_group_name_length check (char_length(btrim(name)) between 1 and 100)
);
create unique index campaign_group_name_unique on campaign_group (campaign_id, lower(btrim(name)));
alter table campaign_group enable row level security;

alter table campaign_link add column group_id uuid references campaign_group (id) on delete cascade;
alter table survey_session add column group_id uuid references campaign_group (id) on delete set null;
alter table participation add column group_id uuid references campaign_group (id) on delete restrict;

-- Bestehende Links und Antworten: je Kampagne ein Kreis „Alle Teilnehmenden“, dem alle
-- bisherigen Links, Abgaben und offenen Sitzungen zugeordnet werden (bisher gab es nur einen
-- Link je Kampagne). Auch Kampagnen mit Antworten, aber ohne Link, erhalten den Kreis, damit
-- keine Antwort ohne Kreis bleibt (Differenzschutz, 17.6).
insert into campaign_group (campaign_id, name)
select campaign_id, 'Alle Teilnehmenden' from campaign_link
union
select campaign_id, 'Alle Teilnehmenden' from participation
union
select campaign_id, 'Alle Teilnehmenden' from survey_session;
update campaign_link l set group_id = g.id from campaign_group g where g.campaign_id = l.campaign_id;
update participation p set group_id = g.id from campaign_group g where g.campaign_id = p.campaign_id;
update survey_session s set group_id = g.id from campaign_group g where g.campaign_id = s.campaign_id;

alter table campaign_link alter column group_id set not null;
-- Höchstens ein gültiger Link je Teilnehmerkreis (bisher je Kampagne, 7.15).
drop index campaign_link_one_active;
create unique index campaign_link_one_active on campaign_link (group_id) where revoked_at is null;
