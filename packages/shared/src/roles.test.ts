import { describe, expect, it } from 'vitest';
import { effectiveRoles, ROLES } from './domain.js';

describe('Wirksame Rollen (Anforderung 19.6)', () => {
  it('Administration umfasst alle Rollen', () => {
    expect(effectiveRoles(['ADMIN'])).toEqual([...ROLES]);
  });
  it('Kampagnen umfasst „Auswertung lesen“', () => {
    expect(effectiveRoles(['KAMPAGNEN'])).toEqual(['KAMPAGNEN', 'AUSWERTUNG']);
    expect(effectiveRoles(['WERTE', 'KAMPAGNEN'])).toEqual(['WERTE', 'KAMPAGNEN', 'AUSWERTUNG']);
  });
  it('lässt übrige Rollen unverändert', () => {
    expect(effectiveRoles(['WERTE'])).toEqual(['WERTE']);
    expect(effectiveRoles(['AUSWERTUNG'])).toEqual(['AUSWERTUNG']);
  });
});
