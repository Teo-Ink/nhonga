import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * DB-01: expand, then contract (docs/runbooks/migracoes.md).
 *
 * Old and new API tasks serve traffic together during a deploy, and a rollback
 * runs old code on the new schema. A migration that removes or tightens
 * something must therefore ship one deploy after the code stopped needing it,
 * and say so in a `-- contract:` comment. Migrations up to 0031 predate the
 * rule.
 */
const FIRST_CHECKED = 32;

const CONTRACTING: ReadonlyArray<[RegExp, string]> = [
  [/\bdrop\s+table\b/i, 'DROP TABLE'],
  [/\bdrop\s+column\b/i, 'DROP COLUMN'],
  [/\brename\s+(to|column)\b/i, 'RENAME'],
  [/\balter\s+column\s+"?\w+"?\s+(set\s+data\s+)?type\b/i, 'ALTER COLUMN TYPE'],
  [/\balter\s+column\s+"?\w+"?\s+set\s+not\s+null\b/i, 'SET NOT NULL'],
  [/\btruncate\b/i, 'TRUNCATE'],
];

/** ADD COLUMN ... NOT NULL without a DEFAULT breaks inserts from old code. */
function addsRequiredColumn(statement: string): boolean {
  return (
    /\badd\s+column\b/i.test(statement) &&
    /\bnot\s+null\b/i.test(statement) &&
    !/\bdefault\b/i.test(statement)
  );
}

export function contractingOperations(sqlText: string): string[] {
  const code = sqlText
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const found = new Set<string>();
  for (const statement of code.split(';')) {
    for (const [pattern, name] of CONTRACTING) if (pattern.test(statement)) found.add(name);
    if (addsRequiredColumn(statement)) found.add('ADD COLUMN NOT NULL without DEFAULT');
  }
  return [...found];
}

export function hasContractNote(sqlText: string): boolean {
  return /^[ \t]*--[ \t]*contract:[ \t]*\S+/im.test(sqlText);
}

describe('migration rule: expand, then contract (DB-01)', () => {
  it('recognises the operations old code cannot survive', () => {
    expect(contractingOperations('ALTER TABLE "a" DROP COLUMN "b";')).toEqual(['DROP COLUMN']);
    expect(contractingOperations('ALTER TABLE a RENAME TO b;')).toEqual(['RENAME']);
    expect(contractingOperations('ALTER TABLE a ALTER COLUMN "b" SET NOT NULL;')).toEqual([
      'SET NOT NULL',
    ]);
    expect(contractingOperations('ALTER TABLE a ALTER COLUMN b TYPE bigint;')).toEqual([
      'ALTER COLUMN TYPE',
    ]);
    expect(contractingOperations('ALTER TABLE a ADD COLUMN b text NOT NULL;')).toEqual([
      'ADD COLUMN NOT NULL without DEFAULT',
    ]);
  });

  it('lets additive and loosening changes through', () => {
    const additive = `
      CREATE TABLE IF NOT EXISTS t (id uuid primary key);
      ALTER TABLE a ADD COLUMN IF NOT EXISTS b text;
      ALTER TABLE a ADD COLUMN c int NOT NULL DEFAULT 0;
      ALTER TABLE a ALTER COLUMN d DROP NOT NULL;
      ALTER TABLE a DROP CONSTRAINT IF EXISTS a_check;
      DROP TRIGGER IF EXISTS trg ON a;
      -- DROP COLUMN in a comment is not an operation
      CREATE INDEX IF NOT EXISTS a_b_idx ON a (b);`;
    expect(contractingOperations(additive)).toEqual([]);
  });

  it('accepts a contracting migration only with a contract note', () => {
    expect(hasContractNote('ALTER TABLE a DROP COLUMN b;')).toBe(false);
    expect(
      hasContractNote('-- contract: expand em 0034 (PR #101)\nALTER TABLE a DROP COLUMN b;'),
    ).toBe(true);
    expect(hasContractNote('-- contract:\nALTER TABLE a DROP COLUMN b;')).toBe(false);
  });

  it('every migration after 0031 follows the rule', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle');
    const offenders: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
      const number = Number(file.slice(0, 4));
      if (!Number.isFinite(number) || number < FIRST_CHECKED) continue;
      const text = readFileSync(join(dir, file), 'utf8');
      const operations = contractingOperations(text);
      if (operations.length > 0 && !hasContractNote(text)) {
        offenders.push(`${file}: ${operations.join(', ')}`);
      }
    }
    expect(
      offenders,
      'contracting migration without a "-- contract:" note (docs/runbooks/migracoes.md)',
    ).toEqual([]);
  });
});
