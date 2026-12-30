import type { ChannelSetup, Connection, Notifications } from '../../../shared/contract.ts';
import type { Fetch } from '../domain/probe.ts';
import type { Store } from '../store/store.ts';
import { netFrom, PROVIDERS } from './channels.ts';
import { heartbeat } from './heartbeat.ts';
import { setting, type Net, type Notifier, type Provider, type Settings } from './notifier.ts';
import { newIdentity, pushChannel, sendTo, type Device, type Identity } from './push.ts';
import { vaultFrom, type Vault } from './vault.ts';

const ALL: readonly Provider[] = [...PROVIDERS, heartbeat];
const MAX = 300;
const MAX_DEVICES = 20;
const PUSH = 'push';
const NO_VAULT = 'Il manque la clé qui protège les réglages. Relance la mise en ligne de Vigie : elle la crée.';

interface Devices {
  identity: Identity;
  list: Device[];
}

async function idOf({ endpoint }: Device): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Une saisie à corriger. Le texte est montré tel quel à l'écran. */
export class Rejected extends Error {}

interface Options {
  store: Store;
  now: () => number;
  fetch: Fetch;
  /** Réglages posés chez l'hébergeur, dont SETTINGS_KEY. Ceux faits dans Vigie passent avant. */
  env?: Settings;
  /** Canaux ajoutés tels quels : la console de la démonstration. */
  extra?: readonly Notifier[];
}

interface Found {
  provider: Provider;
  set: ChannelSetup['set'];
  settings: Settings;
}

/** Où prévenir : lit, vérifie et range les réglages faits dans Vigie. Quand prévenir reste dans domain/alerts.ts. */
export class NotificationCenter {
  private readonly store: Store;
  private readonly now: () => number;
  private readonly net: Net;
  private readonly env: Settings;
  private readonly extra: readonly Notifier[];
  private readonly vault: Vault | null;

  constructor({ store, now, fetch, env = {}, extra = [] }: Options) {
    this.store = store;
    this.now = now;
    this.net = netFrom(fetch);
    this.env = env;
    this.extra = extra;
    this.vault = vaultFrom(setting(env, 'SETTINGS_KEY'));
  }

  private async read(): Promise<Found[]> {
    const rows = await this.store.settings();
    return Promise.all(
      ALL.map(async (provider): Promise<Found> => {
        const sealed = rows.get(provider.id);
        if (sealed === undefined) {
          const inEnv = provider.channel(this.env, this.net) !== null;
          return { provider, set: inEnv ? 'server' : null, settings: this.env };
        }
        const settings = await this.vault?.open(provider.id, sealed).catch(() => null);
        return settings ? { provider, set: 'here', settings } : { provider, set: 'broken', settings: {} };
      }),
    );
  }

  /** Un réglage illisible donne un canal qui échoue : cela se voit dans le journal, au lieu d'un silence. */
  private notifier({ provider, set, settings }: Found): Notifier | null {
    if (set !== 'broken') return provider.channel(settings, this.net);
    return { name: provider.name, send: () => Promise.reject(new Error('réglage illisible, à refaire dans Réglages')) };
  }

  async channels(): Promise<Notifier[]> {
    const found = (await this.read()).filter((f) => f.provider !== heartbeat);
    return [...this.extra, ...found.flatMap((f) => this.notifier(f) ?? []), ...(await this.deviceChannel())];
  }

  /** Dit au service extérieur que Vigie tourne. S'il n'entend plus rien, c'est lui qui prévient. */
  async beat(): Promise<void> {
    const found = (await this.read()).find((f) => f.provider === heartbeat);
    await (found && this.notifier(found))
      ?.send({ title: '', body: '', priority: 'low' })
      .catch(() => console.error('Signal de vie non envoyé'));
  }

  async view(): Promise<Notifications> {
    const found = await this.read();
    return {
      channels: (await this.channels()).map((c) => c.name),
      canSave: this.vault !== null,
      devices: await Promise.all(((await this.devices().catch(() => null))?.list ?? []).map(idOf)),
      setups: found.map(({ provider: { id, name, help, link, fields }, set }) => ({
        id,
        name,
        help,
        ...(link ? { link } : {}),
        fields: fields.map(({ name, label, placeholder, optional }) => ({ name, label, placeholder, ...(optional ? { optional } : {}) })),
        set,
      })),
    };
  }

  /** N'enregistre qu'après un envoi réussi. Rend `null` si ce canal n'existe pas. */
  async connect(id: string, input: Readonly<Record<string, string>>): Promise<Connection | null> {
    const provider = ALL.find((p) => p.id === id);
    if (!provider) return null;
    if (!this.vault) throw new Rejected(NO_VAULT);
    let values: Record<string, string> = {};
    for (const f of provider.fields) {
      const value = (input[f.name] ?? '').trim();
      if (!value && f.optional) continue;
      if (value.length > MAX || !f.valid.test(value)) throw new Rejected(f.wrong);
      values[f.name] = value;
    }
    try {
      const pairing = await provider.pair?.(values, this.net);
      if (pairing && 'open' in pairing) return { done: false, open: pairing.open };
      values = { ...values, ...pairing?.found };
      await provider
        .channel(values, this.net)
        ?.send({ title: 'Vigie est branchée', body: 'Tu recevras ici les problèmes de tes applis.', priority: 'normal' });
    } catch (e) {
      const why = e instanceof Error ? e.message : 'erreur inconnue';
      throw new Rejected(/[.]$/.test(why) ? why : `Rien n’est enregistré, l’essai a échoué : ${why}.`, { cause: e });
    }
    await this.store.saveSetting(id, await this.vault.seal(id, values), `${provider.name} : réglé`, this.now());
    return { done: true };
  }

  // ---------- Appareils ----------

  /** `null` si rien n'est réglé. Échoue si la clé qui protège les réglages a changé. */
  private async devices(): Promise<Devices | null> {
    const sealed = (await this.store.settings()).get(PUSH);
    if (sealed === undefined) return null;
    const saved = await this.vault?.open(PUSH, sealed);
    if (!saved) throw new Error('réglage illisible');
    const { publicKey = '', privateKey = '', list = '[]' } = saved;
    return { identity: { publicKey, privateKey }, list: JSON.parse(list) as Device[] };
  }

  private async saveDevices({ identity, list }: Devices, text: string | null): Promise<void> {
    if (!this.vault) throw new Rejected(NO_VAULT);
    await this.store.saveSetting(PUSH, await this.vault.seal(PUSH, { ...identity, list: JSON.stringify(list) }), text, this.now());
  }

  private async deviceChannel(): Promise<Notifier[]> {
    try {
      const found = await this.devices();
      if (!found?.list.length) return [];
      return [pushChannel(found.list, found.identity, this.net, this.now, (gone) => this.forget(gone))];
    } catch {
      return [{ name: 'les appareils installés', send: () => Promise.reject(new Error('réglage illisible, à réactiver dans Réglages')) }];
    }
  }

  /** Relu juste avant : un appareil a pu être ajouté pendant l'envoi. */
  private async forget(gone: readonly Device[]): Promise<void> {
    const found = await this.devices();
    if (!found) return;
    const list = found.list.filter((d) => !gone.some((g) => g.endpoint === d.endpoint));
    await this.saveDevices({ ...found, list }, 'Notifications : un appareil ne les reçoit plus, il est retiré');
  }

  /** La clé publique à laquelle un appareil s'abonne. Créée au premier besoin. */
  async deviceKey(): Promise<string> {
    const found = await this.devices().catch(() => null);
    if (found) return found.identity.publicKey;
    const identity = await newIdentity();
    await this.saveDevices({ identity, list: [] }, null);
    return identity.publicKey;
  }

  /** N'enregistre qu'après un envoi réussi. */
  async addDevice(device: Device): Promise<void> {
    const found = await this.devices();
    if (!found) throw new Rejected('Recharge Vigie, puis réessaie.');
    if (found.list.length >= MAX_DEVICES) throw new Rejected('Trop d’appareils : retires-en un d’abord.');
    try {
      const message = { title: 'Vigie est branchée', body: 'Tu recevras ici les problèmes de tes applis.', priority: 'normal' } as const;
      await sendTo(device, found.identity, message, this.net, this.now());
    } catch (e) {
      throw new Rejected(`Rien n’est enregistré, l’essai a échoué : ${e instanceof Error ? e.message : 'erreur inconnue'}.`, { cause: e });
    }
    const list = [...found.list.filter((d) => d.endpoint !== device.endpoint), device];
    await this.saveDevices({ ...found, list }, 'Notifications : activées sur un appareil');
  }

  /** Déjà parti ? C'est ce qui était voulu. */
  async removeDevice(id: string): Promise<void> {
    const found = await this.devices().catch(() => null);
    if (!found) return;
    const ids = await Promise.all(found.list.map(idOf));
    if (ids.includes(id))
      await this.saveDevices({ ...found, list: found.list.filter((_, i) => ids[i] !== id) }, 'Notifications : retirées d’un appareil');
  }

  async disconnect(id: string): Promise<boolean> {
    const provider = ALL.find((p) => p.id === id);
    if (provider) await this.store.dropSetting(id, `${provider.name} : retiré`, this.now());
    return provider !== undefined;
  }
}
