import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { cloudflareAccess } from '../src/cloudflare/access.ts';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const other = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'RS256', kid: 'k' }] });
const config = { team: 'equipe.cloudflareaccess.com', audience: 'aud', owners: 'Moi@exemple.fr, autre@exemple.fr' };

const token = (over: { email?: string; iss?: string; aud?: string; exp?: string; key?: CryptoKey } = {}) =>
  new SignJWT(over.email === '' ? {} : { email: over.email ?? 'moi@exemple.fr' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k' })
    .setIssuer(over.iss ?? 'https://equipe.cloudflareaccess.com')
    .setAudience(over.aud ?? 'aud')
    .setIssuedAt()
    .setExpirationTime(over.exp ?? '1h')
    .sign(over.key ?? privateKey);
const ask = (jwt?: string) => new Request('https://vigie.example/api/state', { headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} });

describe('accès par Cloudflare Access', () => {
  const isOwner = cloudflareAccess(config, keys);

  it('laisse entrer le propriétaire', async () => {
    expect(await isOwner(ask(await token()))).toBe(true);
  });

  it.each([
    ['sans jeton', async () => undefined],
    ['un jeton illisible', async () => 'x.y.z'],
    ['une autre adresse', () => token({ email: 'intrus@exemple.fr' })],
    ['un jeton sans adresse', () => token({ email: '' })],
    ['un autre site', () => token({ aud: 'autre' })],
    ['une autre équipe', () => token({ iss: 'https://autre.cloudflareaccess.com' })],
    ['un jeton expiré', () => token({ exp: '-1h' })],
    ['une autre signature', () => token({ key: other.privateKey })],
  ])('refuse %s', async (_, make) => {
    expect(await isOwner(ask(await make()))).toBe(false);
  });

  it.each([{ team: '' }, { audience: '' }, { owners: ' , ' }])('refuse tout si la configuration est incomplète (%o)', async (over) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await cloudflareAccess({ ...config, ...over }, keys)(ask(await token()))).toBe(false);
    quiet.mockRestore();
  });
});
