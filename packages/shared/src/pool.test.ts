import { describe, expect, it } from 'vitest';
import { expectedAnswersPerItem, suggestPoolSize } from './pool.js';

const base = { perPerson: 30, threshold: 5, available: 240, cells: 12 };

describe('Pool-Vorschlag (16.1–16.3)', () => {
  it('wählt den grössten Pool mit mindestens Schwelle Antworten je Frage, in ganzen Runden', () => {
    expect(suggestPoolSize({ ...base, participants: 10 })).toEqual({
      size: 60,
      answersPerItem: 5,
      limit: null,
    });
    // 25 × 30 / 5 = 150 → abgerundet auf ein Vielfaches von 12
    expect(suggestPoolSize({ ...base, participants: 25 })?.size).toBe(144);
  });

  it('nimmt alle Fragen, wenn genug Teilnehmende da sind', () => {
    expect(suggestPoolSize({ ...base, participants: 100 })).toMatchObject({
      size: 240,
      limit: 'ALL',
    });
  });

  it('bleibt mindestens so gross wie die Fragen je Person', () => {
    const s = suggestPoolSize({ ...base, participants: 4 });
    expect(s).toMatchObject({ size: 36, limit: 'MIN_PER_PERSON' });
    expect(s!.answersPerItem).toBeLessThan(5);
  });

  it('liefert ohne Angaben keinen Vorschlag', () => {
    expect(suggestPoolSize({ ...base, participants: 0 })).toBeNull();
    expect(suggestPoolSize({ ...base, participants: 10, available: 0 })).toBeNull();
  });

  it('berechnet erwartete Antworten je Frage', () => {
    expect(expectedAnswersPerItem(10, 30, 240)).toBe(1.25);
    expect(expectedAnswersPerItem(10, 30, 20)).toBe(10); // Pool kleiner als Fragen je Person
    expect(expectedAnswersPerItem(10, 30, 0)).toBeNull();
  });
});
