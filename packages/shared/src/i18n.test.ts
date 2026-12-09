import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_STATUS_LABELS,
  ITEM_STATUS_LABELS,
  ITEM_TYPE_LABELS,
  PERSPECTIVE_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from './domain.js';
import { localized, translate, translateMessage } from './i18n.js';
import { FR } from './i18n/fr.js';
import { IT } from './i18n/it.js';

const WEB_SRC = join(import.meta.dirname, '../../../apps/web/src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(f) && !f.includes('.test.') ? [p] : [];
  });
}

/** Alle deutschen Texte, die die Oberfläche mit t('…') oder tx('…') übersetzt. */
function uiKeys(): Set<string> {
  const keys = new Set<string>();
  for (const file of sourceFiles(WEB_SRC)) {
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node) => {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        (n.expression.text === 't' || n.expression.text === 'tx')
      ) {
        const a = n.arguments[0];
        if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) keys.add(a.text);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return keys;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Übersetzungskataloge (Anforderung 13)', () => {
  const labels = [
    PERSPECTIVE_LABELS,
    ITEM_TYPE_LABELS,
    ITEM_STATUS_LABELS,
    CAMPAIGN_STATUS_LABELS,
    ROLE_LABELS,
    ROLE_DESCRIPTIONS,
  ].flatMap((l) => Object.values(l) as string[]);

  it('übersetzt jeden Text der Oberfläche und alle Bezeichnungen ins Französische und Italienische', () => {
    const keys = [...uiKeys(), ...labels];
    expect(keys.length).toBeGreaterThan(200);
    expect(keys.filter((k) => !(k in FR))).toEqual([]);
    expect(keys.filter((k) => !(k in IT))).toEqual([]);
  });

  it('führt in beiden Katalogen dieselben Einträge mit denselben Platzhaltern', () => {
    expect(Object.keys(IT).sort()).toEqual(Object.keys(FR).sort());
    for (const [de, fr] of Object.entries(FR)) {
      expect(placeholders(fr), `FR: ${de}`).toEqual(placeholders(de));
      expect(placeholders(IT[de]!), `IT: ${de}`).toEqual(placeholders(de));
      expect(fr.trim(), `FR leer: ${de}`).not.toBe('');
    }
  });

  it('setzt Platzhalter ein und fällt bei fehlenden Einträgen auf Deutsch zurück', () => {
    expect(translate('fr', '{n} Fragen', { n: 3 })).toBe('3 questions');
    expect(translate('it', 'Unbekannt {x}', { x: 1 })).toBe('Unbekannt 1');
    expect(translate('de', '{n} Fragen', { n: 3 })).toBe('3 Fragen');
  });

  it('übersetzt Meldungen der Form „Kopf: Grund“ in beiden Teilen', () => {
    expect(
      translateMessage(
        'it',
        'Freigabe nicht möglich: Der Fragetext muss 1 bis 500 Zeichen lang sein.',
      ),
    ).toBe(
      'Approvazione non possibile: Il testo della domanda deve contenere da 1 a 500 caratteri.',
    );
  });

  it('zeigt übersetzte Inhalte und sonst den deutschen Text', () => {
    const tr = { fr: { text: 'Texte' } };
    expect(localized('fr', 'Text', tr, 'text')).toBe('Texte');
    expect(localized('it', 'Text', tr, 'text')).toBe('Text');
    expect(localized('fr', 'Text', { fr: { text: '' } }, 'text')).toBe('Text');
  });
});
