import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNewer, updateOf, type Release } from '../src/domain/release.ts';

const SCRIPT = join(import.meta.dirname, '../../clients/script');

describe('publication du script', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vigie-publication-'));
    cpSync(SCRIPT, join(dir, 'script'), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true }));
  const release = () =>
    execFileSync('sh', [join(dir, 'script/release.sh'), join(dir, 'sortie')], { stdio: 'pipe' })
      .toString()
      .trim();
  const read = (path: string) => readFileSync(join(dir, path), 'utf8');
  const change = (from: string, to: string) =>
    writeFileSync(join(dir, 'script/CHANGELOG.md'), read('script/CHANGELOG.md').replace(from, to));

  it('décrit le vrai script, avec la même commande que Vigie', () => {
    const version = release();
    const card = JSON.parse(read('sortie/page/script.json')) as Release;
    expect(card.version).toBe(version);
    expect(card.sha256).toBe(
      createHash('sha256')
        .update(readFileSync(join(SCRIPT, 'vigie')))
        .digest('hex'),
    );
    const { command } = updateOf(card, null);
    expect(read('sortie/notes.md')).toContain(command);
    expect(read('sortie/page/README.md')).toContain(command);
    expect(read('sortie/notes.md')).toContain('### À faire');
  });

  it('retient le dernier correctif de sécurité', () => {
    change('### Ce qui change', '### Sécurité');
    const version = release();
    expect(JSON.parse(read('sortie/page/script.json'))).toMatchObject({ security: version });
  });

  it('refuse une version sans notes, ou qui ne dit pas quoi faire', () => {
    change('### À faire', '### Rien');
    expect(release).toThrow(/À faire/);
    // Le premier titre est celui de la dernière version.
    change('\n## ', '\n## 0.');
    expect(release).toThrow(/CHANGELOG/);
  });

  it('compare les versions nombre par nombre', () => {
    expect([isNewer('1.10.0', '1.9.9'), isNewer('1.0.0', '1.0.0'), isNewer('1.2.0', '2.0.0'), isNewer('1.0.1', '1.0.0')]).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });
});
