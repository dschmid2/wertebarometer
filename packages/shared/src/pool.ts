/**
 * Pool-Vorschlag (Anforderung 16.1–16.3): Wie viele Fragen braucht eine Kampagne, damit jede
 * Frage von genügend Personen beantwortet wird?
 *
 * Erwartete Antworten je Frage = Teilnehmende × Fragen je Person / Poolgrösse. Der Vorschlag
 * wählt den grössten Pool, bei dem jede Frage im Schnitt mindestens so viele Antworten erhält
 * wie die Anonymitätsschwelle – gerundet auf ganze Runden über alle Kombinationen aus Wert und
 * Perspektive, damit die Ziehung ausgewogen bleibt.
 */

/** Erwartete Antworten je Frage (Durchschnitt); `null`, wenn der Pool leer ist. */
export function expectedAnswersPerItem(
  participants: number,
  perPerson: number,
  poolSize: number,
): number | null {
  if (poolSize <= 0) return null;
  return (participants * Math.min(perPerson, poolSize)) / poolSize;
}

export interface PoolSuggestionInput {
  /** Erwartete Teilnehmende. */
  participants: number;
  /** Fragen je Person. */
  perPerson: number;
  /** Anonymitätsschwelle = angestrebte Antworten je Frage. */
  threshold: number;
  /** Freigegebene Fragen, die zur Auswahl stehen. */
  available: number;
  /** Kombinationen aus Wert und Perspektive unter den verfügbaren Fragen (z. B. 4 × 4 = 16). */
  cells: number;
}

export interface PoolSuggestion {
  size: number;
  /** Erwartete Antworten je Frage beim vorgeschlagenen Pool. */
  answersPerItem: number;
  /**
   * Warum der Vorschlag nicht genau dem Ziel entspricht: `ALL` – alle verfügbaren Fragen
   * reichen; `MIN_PER_PERSON` – der Pool muss mindestens so gross sein wie die Fragen je Person,
   * das Ziel wird damit nicht erreicht.
   */
  limit: 'ALL' | 'MIN_PER_PERSON' | null;
}

export function suggestPoolSize(input: PoolSuggestionInput): PoolSuggestion | null {
  const { participants, perPerson, threshold, available } = input;
  if (participants < 1 || perPerson < 1 || threshold < 1 || available < 1) return null;
  const cells = Math.max(1, Math.min(input.cells, available));
  const k = Math.min(perPerson, available);
  const roundUp = (n: number) => Math.min(available, Math.ceil(n / cells) * cells);
  const ideal = Math.floor((participants * k) / threshold);
  let size: number;
  let limit: PoolSuggestion['limit'] = null;
  if (ideal >= available) {
    size = available;
    limit = 'ALL';
  } else {
    size = Math.floor(ideal / cells) * cells;
    const min = roundUp(k);
    if (size < min) {
      size = min;
      limit = 'MIN_PER_PERSON';
    }
  }
  return { size, answersPerItem: expectedAnswersPerItem(participants, k, size)!, limit };
}
