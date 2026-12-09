-- Fragen auf Fokussätze beziehen (Anforderung 14)
--
-- Jede Frage zielt auf genau einen Fokussatz. Der Fokussatz gehört zu einem Unternehmenswert, dem die
-- Frage mit einer Gewichtung > 0 % zugeordnet ist; das prüft die API beim Speichern.
--
-- Der Bezug ist eine Einordnung und gehört nicht zum unveränderlichen Inhalt einer verwendeten Frage:
-- kb_item_guard prüft die Spalte bewusst nicht. So kann er nachträglich ergänzt oder korrigiert werden,
-- und beim Löschen eines Fokussatzes verlieren auch verwendete Fragen den Bezug (on delete set null).

alter table item add column focus_sentence_id uuid references focus_sentence (id) on delete set null;

create index item_focus_sentence_idx on item (focus_sentence_id);
