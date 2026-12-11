-- Selbstregistrierung und eigene Organisationen (Anforderung 19)
--
-- - Jeder angemeldete Benutzer kann Organisationen anlegen; `created_by` merkt sich, wer, damit
--   die Anzahl je Benutzer begrenzt werden kann. Bestehende Organisationen bleiben ohne Ersteller.
-- - Organisationen werden nicht gelöscht, sondern archiviert (`archived_at`); Daten bleiben erhalten.
-- - Namen sind nicht mehr systemweit eindeutig (sonst verriete die Fehlermeldung fremde
--   Organisationen), sondern nur unter den aktiven Organisationen desselben Erstellers.
-- - Neue Rolle AUSWERTUNG („Auswertung lesen“).

alter table organization add column created_by text;
alter table organization add column archived_at timestamptz;

alter table organization drop constraint organization_name_unique;
create unique index organization_name_unique
  on organization (coalesce(created_by, ''), lower(btrim(name)))
  where archived_at is null;

create index organization_created_by_idx on organization (created_by) where archived_at is null;

alter table organization_member drop constraint organization_member_roles_valid;
alter table organization_member add constraint organization_member_roles_valid check (
  cardinality(roles) >= 1 and roles <@ array['ADMIN', 'WERTE', 'KAMPAGNEN', 'AUSWERTUNG']::text[]
);
