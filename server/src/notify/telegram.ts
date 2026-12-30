import { hashKey } from '../domain/keys.ts';
import { Refused, required, setting, type Provider } from './notifier.ts';

const api = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;

/** Glissé dans le lien « Démarrer ». Impossible à deviner sans le jeton : un inconnu qui écrit au robot n'est pas pris pour toi. */
export const startCode = async (token: string): Promise<string> => (await hashKey(`vigie telegram ${token}`)).slice(0, 32);

interface Update {
  message?: { text?: string; chat?: { id: number; type: string } };
}

/** TELEGRAM_BOT_TOKEN : donné par @BotFather. TELEGRAM_CHAT_ID : la conversation qui reçoit les messages, trouvée par `pair`. */
export const telegram: Provider = {
  id: 'telegram',
  name: 'Telegram',
  help: 'Écris /newbot à BotFather, dans Telegram. Il te demande un nom, puis te donne un jeton : colle-le ici.',
  link: { url: 'https://t.me/BotFather', label: 'Ouvrir BotFather' },
  fields: [
    {
      name: 'TELEGRAM_BOT_TOKEN',
      label: 'Jeton du robot',
      placeholder: '123456789:AA…',
      valid: /^\d+:[\w-]{20,}$/,
      wrong: 'Ce jeton est incomplet : il ressemble à 123456789:AA…',
    },
  ],
  channel(settings, net) {
    if (!setting(settings, 'TELEGRAM_BOT_TOKEN') && !setting(settings, 'TELEGRAM_CHAT_ID')) return null;
    return {
      name: 'Telegram',
      async send({ title, body, priority }) {
        // Texte brut : rien à échapper, et un nom d'appli ne peut pas casser la mise en forme.
        await net.post(api(required(settings, 'TELEGRAM_BOT_TOKEN'), 'sendMessage'), {
          chat_id: required(settings, 'TELEGRAM_CHAT_ID'),
          text: `${title}\n\n${body}`,
          disable_notification: priority === 'low',
        });
      },
    };
  },
  async pair(settings, net) {
    const token = required(settings, 'TELEGRAM_BOT_TOKEN');
    const ask = async <T>(method: string) => (JSON.parse(await net.get(api(token, method))) as { result: T }).result;
    try {
      const code = await startCode(token);
      const chat = (await ask<Update[]>('getUpdates')).findLast(
        (u) => u.message?.text === `/start ${code}` && u.message.chat?.type === 'private',
      )?.message?.chat;
      if (chat) return { found: { TELEGRAM_CHAT_ID: String(chat.id) } };
      const { username } = await ask<{ username: string }>('getMe');
      return { open: `https://t.me/${encodeURIComponent(username)}?start=${code}` };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (e.status === 409) throw new Error('Ce robot sert déjà ailleurs. Crées-en un autre avec BotFather.', { cause: e });
      if (e.status === 401 || e.status === 404) throw new Error('Telegram ne reconnaît pas ce jeton. Recopie-le en entier.', { cause: e });
      throw e;
    }
  },
};
