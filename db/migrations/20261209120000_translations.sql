-- Mehrsprachigkeit (Anforderung 13)
--
-- 1. Inhalte (Werte, Fokussätze, Fragen) tragen Übersetzungen als JSON-Objekt je Sprache, z. B.
--    {"fr": {"name": "…"}, "it": {"name": "…", "description": "…"}}. Deutsch bleibt die Ausgangssprache in den
--    bisherigen Spalten; fehlt eine Übersetzung, wird der deutsche Text angezeigt.
-- 2. Die Sprache der Oberfläche wird je Benutzer gespeichert.
--
-- Übersetzungen gehören nicht zum unveränderlichen Inhalt einer verwendeten Frage: Der Trigger
-- kb_item_guard prüft die Spalte bewusst nicht, damit Übersetzungen auch nachträglich ergänzt
-- oder korrigiert werden können.

alter table value add column translations jsonb not null default '{}'::jsonb;
alter table value add constraint value_translations_object check (jsonb_typeof(translations) = 'object');

alter table focus_sentence add column translations jsonb not null default '{}'::jsonb;
alter table focus_sentence add constraint focus_sentence_translations_object check (jsonb_typeof(translations) = 'object');

alter table item add column translations jsonb not null default '{}'::jsonb;
alter table item add constraint item_translations_object check (jsonb_typeof(translations) = 'object');

create table user_setting (
  user_id    text primary key,
  locale     text not null default 'de',
  updated_at timestamptz not null default now(),
  constraint user_setting_locale_valid check (locale in ('de', 'fr', 'it'))
);
alter table user_setting enable row level security;
