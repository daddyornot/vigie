import { expect, it, vi } from 'vitest';
import type { Fetch } from '../src/domain/probe.ts';
import { netFrom } from '../src/notify/channels.ts';
import { authorization, decode, encode, encrypt, newIdentity, pushChannel, type Device } from '../src/notify/push.ts';
import { NOW } from './helpers.ts';

/** L'exemple de la norme (RFC 8291, annexe A). */
const DEVICE: Device = {
  endpoint: 'https://push.example/secret',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

it('chiffre comme l’exemple de la norme', async () => {
  const own = {
    publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  };
  const body = await encrypt(DEVICE, 'When I grow up, I want to be a watermelon', own, decode('DGv6ra1nlYgDCS1FRnbzlw'));
  expect(encode(body)).toBe(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

it('signe pour le service d’envoi, sans rien dire de l’installation', async () => {
  const identity = await newIdentity();
  const [, head, claims, signature, k] =
    /^vapid t=(.+)\.(.+)\.(.+), k=(.+)$/.exec(await authorization(identity, DEVICE.endpoint, NOW)) ?? [];
  expect(k).toBe(identity.publicKey);
  expect(JSON.parse(new TextDecoder().decode(decode(claims!)))).toEqual({
    aud: 'https://push.example',
    exp: NOW / 1000 + 12 * 3600,
    sub: 'https://github.com/daddyornot/vigie',
  });
  const key = await crypto.subtle.importKey('raw', decode(k!), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const text = new TextEncoder().encode(`${head!}.${claims!}`);
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, decode(signature!), text)).toBe(true);
});

it('oublie un appareil parti, et ne réussit que si un autre a reçu le message', async () => {
  const other = { ...DEVICE, endpoint: 'https://push.example/autre' };
  const answers = new Map([
    [DEVICE.endpoint, 410],
    [other.endpoint, 201],
  ]);
  const fetch = vi.fn<Fetch>(async (url) => new Response(null, { status: answers.get(url)! }));
  const forget = vi.fn(async () => undefined);
  const identity = await newIdentity();
  const send = (devices: Device[]) =>
    pushChannel(devices, identity, netFrom(fetch), () => NOW, forget).send({ title: 'Phare', body: '', priority: 'high' });

  await send([DEVICE, other]);
  expect(forget).toHaveBeenCalledWith([DEVICE]);
  expect(fetch.mock.calls[0]![1].headers).toMatchObject({ 'Content-Encoding': 'aes128gcm', TTL: '86400', Urgency: 'high' });
  await expect(send([DEVICE])).rejects.toThrow('plus aucun appareil');
  answers.set(other.endpoint, 500);
  forget.mockClear();
  await expect(send([other])).rejects.toThrow('réponse 500');
  expect(forget).not.toHaveBeenCalled();
});
