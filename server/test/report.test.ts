import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seedReports } from './helpers.ts';
import { parseReport } from '../src/domain/report.ts';

const base = { v: 1, version: '1.0.0' };
const parse = (extra: object) => parseReport(JSON.stringify({ ...base, ...extra }));

describe('parseReport', () => {
  it('accepte le plus petit rapport possible', () => {
    expect(parse({})).toEqual({ ok: true, report: base, ignored: [] });
  });

  it('accepte les rapports complets de la démonstration', () => {
    for (const r of seedReports()) expect(parseReport(JSON.stringify(r))).toMatchObject({ ok: true });
  });

  it('accepte une description de 600 caractères, pas plus', () => {
    const check = (n: number) => parse({ checks: [{ id: 'a', label: 'A', level: 'ok', value: 'Bien', description: 'a'.repeat(n) }] });
    expect(check(600)).toMatchObject({ ok: true });
    expect(check(601)).toMatchObject({ ok: false });
  });

  it('accepte sans rien ignorer le rapport de référence du starter Spring Boot', () => {
    const raw = readFileSync(join(import.meta.dirname, 'rapport-spring-boot.json'), 'utf8');
    expect(parseReport(raw)).toEqual({ ok: true, report: JSON.parse(raw) as unknown, ignored: [] });
  });

  it.each([
    [
      'un e-mail',
      { jobs: [{ id: 'a', label: 'Rappels', state: 'failed', detail: 'refusé pour lea@exemple.fr' }] },
      'jobs.0.detail : ressemble à une adresse e-mail',
    ],
    [
      'un téléphone',
      { checks: [{ id: 'a', label: 'SMS', level: 'ok', value: 'envoyé au 06 12 34 56 78' }] },
      'checks.0.value : ressemble à un numéro de téléphone',
    ],
    [
      'une date sans fuseau',
      { jobs: [{ id: 'a', label: 'b', state: 'ok', lastAt: '2026-12-24T08:00:00' }] },
      'jobs.0.lastAt : date attendue',
    ],
    [
      'un doublon',
      {
        jobs: [
          { id: 'a', label: 'b', state: 'ok' },
          { id: 'a', label: 'c', state: 'ok' },
        ],
      },
      'jobs : identifiant en double',
    ],
    ['un état inconnu', { jobs: [{ id: 'a', label: 'b', state: 'bizarre' }] }, 'jobs.0.state : valeur manquante ou invalide'],
  ])('refuse %s', (_, extra, why) => {
    const r = parse(extra);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.why).toContain(why);
  });

  it('retire les champs inconnus, en rend le nom sans la valeur, et garde le reste', () => {
    const job = (id: string) => ({ id, label: 'b', state: 'ok' });
    const r = parse({
      mood: { who: 'Léa' },
      'lea@exemple.fr': 1,
      jobs: [
        { ...job('a'), owner: 'Léa' },
        { ...job('b'), owner: 'Max' },
      ],
    });
    expect(r).toEqual({
      ok: true,
      report: { ...base, jobs: [job('a'), job('b')] },
      ignored: ['jobs.owner', 'mood', 'champ sans nom valide'],
    });
  });

  it('un champ inconnu n’excuse pas une donnée personnelle ni un doublon', () => {
    const job = { id: 'a', label: 'b', state: 'ok' };
    expect(parse({ mood: 1, version: 'lea@exemple.fr' })).toMatchObject({ ok: false, why: 'version : ressemble à une adresse e-mail' });
    expect(parse({ mood: 1, jobs: [job, job] })).toMatchObject({ ok: false, why: 'jobs : identifiant en double' });
  });

  it('ne recopie jamais la valeur fautive dans le motif', () => {
    const r = parse({ version: 'lea@exemple.fr' });
    expect(!r.ok && r.why).not.toContain('lea');
  });

  it('n’accepte qu’un chemin comme page, jamais un site', () => {
    const send = (jobs: string) => parseReport(JSON.stringify({ v: 1, version: '1', pages: { jobs } }));
    expect(send('/exploitation/taches?tri=date#echecs').ok).toBe(true);
    for (const bad of [
      'https://ailleurs.example',
      '//ailleurs.example',
      '/\\ailleurs.example',
      'javascript:alert(1)',
      '',
      '/lea@exemple.fr',
    ])
      expect(send(bad), bad).toEqual({ ok: false, why: 'pages.jobs : chemin invalide' });
  });

  it('refuse ce qui n’est pas du JSON', () => {
    expect(parseReport('{')).toMatchObject({ ok: false });
  });

  it('ne prend pas un numéro de facture ou une date pour un téléphone', () => {
    expect(parse({ checks: [{ id: 'a', label: 'Facture', level: 'ok', value: 'PL-2026-0009 du 20 12 2026, 432013312 octets' }] }).ok).toBe(
      true,
    );
  });
});
