-- Bewertungsskala 0 bis 5 (Anforderung 8.2)
--
-- Die Ist-Bewertung reicht neu von 0,00 („trifft überhaupt nicht zu“) bis 5,00 („trifft voll zu“)
-- statt von 1,00 bis 5,00. Bestehende Bewertungen werden linear umgerechnet (neu = (alt − 1) × 1,25),
-- damit die Endpunkte ihre Bedeutung behalten und frühere Kampagnen mit neuen vergleichbar bleiben.
-- Die Umrechnung bildet die alten Klassengrenzen 1,80 / 2,60 / 3,40 / 4,20 genau auf die neuen
-- Grenzen 1 / 2 / 3 / 4 ab; Werte dazwischen werden auf zwei Nachkommastellen gerundet.

alter table answer_item drop constraint answer_item_rating_range;

update answer_item set rating = round((rating - 1) * 1.25, 2) where rating is not null;

alter table answer_item add constraint answer_item_rating_range
  check (rating is null or (rating >= 0 and rating <= 5));
