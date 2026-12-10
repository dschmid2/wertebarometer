-- Vierte Perspektive „Leitung/GL“ (LEITUNG). Die bisherige Perspektive FUEHRUNG heisst in der
-- Oberfläche neu „Vorgesetzter“; der Schlüssel bleibt, damit Fragen, Snapshots und Antworten
-- unverändert gültig sind.
alter table item drop constraint item_perspective_valid;
alter table item add constraint item_perspective_valid
  check (perspective in ('SELBST', 'TEAM', 'FUEHRUNG', 'LEITUNG'));
