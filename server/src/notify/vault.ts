/** Chiffre les réglages avant de les ranger dans la base. La clé, SETTINGS_KEY, reste chez l'hébergeur. */
export interface Vault {
  seal(id: string, values: Record<string, string>): Promise<string>;
  /** Échoue si la clé a changé ou si le texte a été touché. */
  open(id: string, sealed: string): Promise<Record<string, string>>;
}

const IV = 12;

/** `null` si la clé manque ou n'a pas la bonne forme : 64 caractères hexadécimaux. */
export function vaultFrom(hex: string): Vault | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const raw = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  const key = () => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  // Lié à sa ligne : on ne peut pas faire passer un réglage pour un autre.
  const how = (iv: Uint8Array<ArrayBuffer>, id: string) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) });
  return {
    async seal(id, values) {
      const iv = crypto.getRandomValues(new Uint8Array(IV));
      const body = await crypto.subtle.encrypt(how(iv, id), await key(), new TextEncoder().encode(JSON.stringify(values)));
      return btoa(String.fromCharCode(...iv, ...new Uint8Array(body)));
    },
    async open(id, sealed) {
      const all = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
      const body = await crypto.subtle.decrypt(how(all.slice(0, IV), id), await key(), all.slice(IV));
      return JSON.parse(new TextDecoder().decode(body)) as Record<string, string>;
    },
  };
}
