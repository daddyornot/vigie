import { describe, expect, it } from 'vitest';
import { lookAt, nameOf } from '../src/domain/look.ts';

describe('regard sur une adresse', () => {
  it.each([
    ['laboutique.example', '<title>Accueil | La Boutique</title>', 'La Boutique'],
    ['www.smash.example', '<title>Gérer son club facilement</title>', 'Smash'],
    ['app.smash.co.uk', '', 'Smash'],
    ['mon-blog.pages.dev', '<title>Mon blog</title>', 'Mon blog'],
    ['etoile.example', '<title>L&#39;atelier - &Eacute;toile</title>', 'Etoile'],
  ])('trouve le nom de %s', (host, page, name) => {
    expect(nameOf(host, page)).toBe(name);
  });

  const look = (answer: (url: string) => Response) =>
    lookAt(
      'https://a.example/',
      async (url) => answer(url),
      async () => null,
      () => 0,
    );
  const to = (location: string) => new Response(null, { status: 302, headers: { Location: location } });

  it('explique pourquoi une adresse ne convient pas', async () => {
    const why = async (answer: (url: string) => Response) => {
      const seen = await look(answer);
      return seen.ok ? '' : seen.why;
    };
    expect(await why(() => new Response(null, { status: 404 }))).toContain('(404)');
    expect(await why(() => new Response(null, { status: 401 }))).toContain('demande une connexion');
    expect(await why(() => to('https://ailleurs.example/x?jeton=1'))).toBe(
      'Cette adresse renvoie vers https://ailleurs.example. Si c’est bien ton appli, colle celle-là.',
    );
    expect(await why(() => to('http://a.example/'))).toContain('renvoie vers http://a.example');
    expect(await why(() => to('/'))).toContain('renvoie sans fin');
    expect(
      await why(() => {
        throw new Error('réseau');
      }),
    ).toContain('ne répond pas');
  });

  it('suit un renvoi sur le même site', async () => {
    expect(await look((url) => (url.endsWith('/fr') ? new Response('') : to('/fr')))).toMatchObject({
      ok: true,
      url: 'https://a.example/fr',
    });
  });
});
