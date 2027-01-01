/** Ce que la CI doit lancer pour annoncer un déploiement. Montré par l'écran, et essayé pour de vrai par les tests. */

export interface CiNames {
  /** Ce qui distingue ce déploiement des autres. */
  id: string;
  /** L'adresse du déploiement chez la CI. */
  link?: string;
}

/** Assez pour un déploiement ordinaire ; si la fermeture manque, la fenêtre ne reste pas ouverte longtemps. */
export const DEPLOY_MINUTES = 15;

/** Un échec affiche un message et laisse continuer : jamais un déploiement ne dépend de Vigie. */
export function deployCommands(origin: string, label: string, ci: CiNames): { open: string; close: string } {
  const call = (method: string, body: Record<string, string | number>, failed: string) =>
    [
      `curl -fsS -m 10 --retry 2 --retry-max-time 20 -X ${method} "${origin}/ingest/report?type=deploy"`,
      '-H "Authorization: Bearer $VIGIE_DEPLOY_TOKEN"',
      '-H "Content-Type: application/json"',
      `-d "${JSON.stringify(body).replaceAll('"', '\\"')}"`,
      `|| echo "${failed}"`,
    ].join(' \\\n  ');
  return {
    open: call(
      'POST',
      { id: ci.id, label, ...(ci.link ? { link: ci.link } : {}), minutes: DEPLOY_MINUTES },
      'Vigie non prévenue : une alerte SSH peut arriver.',
    ),
    close: call('DELETE', { id: ci.id }, 'Fenêtre non fermée : elle expire seule.'),
  };
}
