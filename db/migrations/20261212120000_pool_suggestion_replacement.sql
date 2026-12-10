-- Erwartete Teilnehmende einer Kampagne (Grundlage des Pool-Vorschlags, 16.1) und
-- Ersatzfragen bei „Betrifft mich nicht“ (16.4–16.7).
alter table campaign add column expected_participants integer
  constraint campaign_expected_participants_range
  check (expected_participants is null or (expected_participants between 1 and 100000));

-- Zusätzlich gezogene Fragen der Sitzung und die Fragen, die eine Ersatzfrage ausgelöst haben.
-- Beide Listen liegen nur in der Sitzung; die gespeicherte Antwort enthält sie nicht (7.19).
alter table survey_session
  add column extra_snapshot_item_ids uuid[] not null default '{}',
  add column replaced_snapshot_item_ids uuid[] not null default '{}';
