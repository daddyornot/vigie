import { required, setting, type Provider } from './notifier.ts';

/** TELEGRAM_BOT_TOKEN : donné par @BotFather. TELEGRAM_CHAT_ID : la conversation qui reçoit les messages. */
export const telegram: Provider = (settings, post) => {
  if (!setting(settings, 'TELEGRAM_BOT_TOKEN') && !setting(settings, 'TELEGRAM_CHAT_ID')) return null;
  return {
    name: 'Telegram',
    async send({ title, body, priority }) {
      const token = required(settings, 'TELEGRAM_BOT_TOKEN');
      // Texte brut : rien à échapper, et un nom d'appli ne peut pas casser la mise en forme.
      await post(`https://api.telegram.org/bot${token}/sendMessage`, {
        chat_id: required(settings, 'TELEGRAM_CHAT_ID'),
        text: `${title}\n\n${body}`,
        disable_notification: priority === 'low',
      });
    },
  };
};
