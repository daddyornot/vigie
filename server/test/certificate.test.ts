import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer as createTcp, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import { createServer, type TlsOptions } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { certificateReader, type Dial } from '../src/domain/certificate.ts';

const dir = mkdtempSync(join(tmpdir(), 'vigie-tls-'));
const open: Server[] = [];
afterAll(() => {
  for (const s of open) s.close();
  rmSync(dir, { recursive: true });
});

function certificate(name: string, algorithm: string[], days: number) {
  const [key, cert] = [join(dir, `${name}.key`), join(dir, `${name}.pem`)];
  const args = [
    'req',
    '-x509',
    '-nodes',
    '-newkey',
    ...algorithm,
    '-keyout',
    key,
    '-out',
    cert,
    '-days',
    String(days),
    '-subj',
    '/CN=essai.example',
  ];
  execFileSync('openssl', args, { stdio: 'ignore' });
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

async function listen(server: Server): Promise<Dial> {
  open.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return () => {
    const socket = connect(port, '127.0.0.1');
    socket.on('error', () => undefined);
    const { readable, writable } = Duplex.toWeb(socket);
    return { readable, writable, close: async () => void socket.destroy() } as unknown as ReturnType<Dial>;
  };
}

const EC = ['ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'];

it.each<[string, string[], number, TlsOptions]>([
  ['ECDSA', EC, 90, {}],
  ['RSA', ['rsa:2048'], 365, {}],
  // Après 2049, la date s'écrit autrement.
  ['une longue durée', EC, 12_000, {}],
])('lit un certificat : %s', async (name, algorithm, days, options) => {
  const pair = certificate(name, algorithm, days);
  const asked: string[] = [];
  const server = createServer({
    ...pair,
    ...options,
    SNICallback: (host, done) => {
      asked.push(host);
      done(null);
    },
  });
  server.on('tlsClientError', () => undefined);
  const { validFrom, validTo } = new X509Certificate(pair.cert);
  expect(await certificateReader(await listen(server))('essai.example')).toEqual({ from: Date.parse(validFrom), to: Date.parse(validTo) });
  expect(asked).toEqual(['essai.example']);
});

it('ne sait pas, sans erreur, quand le serveur ne montre rien', async () => {
  const modern = createServer({ ...certificate('moderne', EC, 90), minVersion: 'TLSv1.3' });
  modern.on('tlsClientError', () => undefined);
  const clear = createTcp((s) => {
    s.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });
  const cut = createTcp((s) => s.destroy());
  for (const server of [modern, clear, cut]) expect(await certificateReader(await listen(server))('essai.example')).toBeNull();
  expect(
    await certificateReader(() => {
      throw new Error('refusé');
    })('essai.example'),
  ).toBeNull();
});
