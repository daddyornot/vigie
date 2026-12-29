import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { IsOwner } from '../http/app.ts';

export interface AccessConfig {
  /** Par exemple « mon-equipe.cloudflareaccess.com ». */
  team?: string;
  /** Identifiant (AUD) de l'application Access qui protège ce site. */
  audience?: string;
  /** Adresses autorisées, séparées par des virgules. */
  owners?: string;
}

/**
 * Deuxième verrou, derrière Cloudflare Access : si Access est mal réglé ou contourné, le jeton manque et tout est refusé.
 * Une configuration incomplète refuse aussi.
 */
export function cloudflareAccess(config: AccessConfig, keys?: JWTVerifyGetKey): IsOwner {
  const owners = (config.owners ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const { team, audience } = config;
  if (!team || !audience || !owners.length) {
    console.error('Accès fermé : ACCESS_TEAM, ACCESS_AUD et OWNER_EMAILS doivent être réglés.');
    return async () => false;
  }
  const issuer = `https://${team}`;
  const jwks = keys ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  return async (request) => {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) return false;
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer, audience, algorithms: ['RS256'] });
      return typeof payload['email'] === 'string' && owners.includes(payload['email'].toLowerCase());
    } catch {
      return false;
    }
  };
}
