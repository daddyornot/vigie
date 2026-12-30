import { connect } from 'cloudflare:sockets';
import type { Dial, Wire } from '../domain/certificate.ts';

/** Cloudflare refuse les adresses de son propre réseau : le certificat de ces sites reste inconnu, et lui-même le renouvelle. */
export const dial: Dial = (hostname) => {
  const socket = connect({ hostname, port: 443 });
  // Une connexion refusée échoue aussi ici ; l'échec est déjà traité à la lecture.
  socket.opened.catch(() => undefined);
  socket.closed.catch(() => undefined);
  return {
    readable: socket.readable as Wire['readable'],
    writable: socket.writable as Wire['writable'],
    close: () => socket.close(),
  };
};
