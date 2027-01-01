const NAMES = 'pass(?:word|wd|phrase)?|mot de passe|mdp|pwd|secret|token|jeton|api[_-]?key';
/** Une valeur écrite en clair. « $VARIABLE » ou « <à remplir> » ne révèlent rien. */
const VALUE = `["']?(?![$"'\\s<])\\S`;

const SIGNS = [
  // password=…, PGPASSWORD=…, « mot de passe : … ». Un chemin vers un fichier de secret, lui, est permis.
  new RegExp(`(?:${NAMES})(?![\\w-]*(?:file|path))[\\w-]*["']?\\s*[=:]\\s*${VALUE}`, 'i'),
  new RegExp(`--?(?:${NAMES})\\s+${VALUE}`, 'i'),
  // mysql -psecret, sshpass -p secret, curl -u nom:secret, https://nom:secret@…
  new RegExp(`\\b(?:mysql|mariadb)\\w*\\b.*\\s-p${VALUE}`, 'i'),
  new RegExp(`\\bsshpass\\s+-p\\s*${VALUE}`, 'i'),
  /\bcurl\b.*\s(?:-u|--user)[\s=]*["']?[^\s:$]+:(?!["']?\$)[^\s]/i,
  /:\/\/[^\s/@]*:[^\s/@]+@/,
  /\b(?:bearer|basic)\s+(?!\$)[\w.+/=-]{8,}/i,
  // Les formes connues de clés, puis toute longue suite de lettres et de chiffres.
  /\b(?:vigie_|ghp_|gho_|github_pat_|glpat-|xox[abp]-|sk[-_]|AKIA|eyJ)[\w-]{8,}/,
  /-----BEGIN/,
  /\b(?=[a-zA-Z]*\d)(?=\d*[a-zA-Z])[a-zA-Z0-9]{32,}\b/,
];

/** Ressemble à un mot de passe ou à un jeton. Rattrape une étourderie, pas tout : la consigne reste de n'en mettre aucun. */
export const looksSecret = (text: string): boolean => SIGNS.some((sign) => sign.test(text));
