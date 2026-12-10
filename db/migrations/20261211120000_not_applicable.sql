-- Antwort „Betrifft mich nicht“ (Anforderung 15)
--
-- Teilnehmende können eine Frage als nicht relevant oder nicht anwendbar beantworten. Eine solche
-- Antwort hat keine Bewertung (`rating is null`): Sie zählt als beantwortet, fliesst aber nicht in
-- Ist-Score, Verteilung und Differenzen ein. Ein Kommentar bleibt möglich.

alter table answer_item alter column rating drop not null;
alter table answer_item drop constraint answer_item_rating_range;
alter table answer_item add constraint answer_item_rating_range
  check (rating is null or (rating >= 1 and rating <= 5));
