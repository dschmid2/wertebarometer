-- Auswahl der Fragen je Kampagne (Anforderung 6.31, 16): Standard ist ein fester Fragensatz,
-- den alle Teilnehmenden vollständig beantworten; die zufällige Auswahl je Person bleibt als
-- Option für grosse Gruppen.
alter table campaign add column selection_mode text not null default 'ALLE'
  constraint campaign_selection_mode_check check (selection_mode in ('ALLE', 'ZUFALL'));

-- Bestehende Kampagnen mit einer echten Teilmenge behalten die zufällige Auswahl.
update campaign c set selection_mode = 'ZUFALL'
where c.items_per_participant is not null
  and c.items_per_participant < case
    when c.status = 'ENTWURF'
      then (select count(*) from campaign_pool_item p where p.campaign_id = c.id)
    else (select count(*) from snapshot_item s where s.campaign_id = c.id)
  end;
