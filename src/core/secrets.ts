// Keeps keys and passwords out of the notes, and out of every prompt.

export const MASK = '[secret removed]';

/**
 * Shapes that are always a credential, whatever surrounds them. Where one
 * may start is limited, so that a long file never takes a long time.
 */
const SHAPES: readonly RegExp[] = [
   /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*KEY-----|$)/g,
   /\bsk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{16,}/g,
   /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
   /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
   /\bglpat-[A-Za-z0-9_-]{16,}/g,
   /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g,
   /\bAIza[A-Za-z0-9_-]{30,}/g,
   /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
   /\bhf_[A-Za-z0-9]{20,}/g,
   /\bgsk_[A-Za-z0-9]{20,}/g,
   /\bnpm_[A-Za-z0-9]{30,}/g,
   /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
   /\bvc[pk]_[A-Za-z0-9]{20,}/g,
   /\b(?:SG\.[\w-]{16,}\.|dop_v1_|shpat_|pypi-|xai-|r8_|re_)[\w-]{16,}/g,
   /(?<=AccountKey=)[\w+/=]{16,}/g,
   /\bKGAT_[A-Za-z0-9]{16,}/g,
   /(?<![\w-])eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g,
   /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g,
   /\b(?:Bearer|Basic)\s+(?=\S*\d)[\w.~+/-]{12,}=*/g,
   new RegExp('https://(?:hooks\\.slack\\.com/services|'
      + 'discord(?:app)?\\.com/api/webhooks)/[\\w/-]+', 'g'),
];

/** The words people put in front of a secret. */
const LABELS = 'pass(?:(?:word|code|wd|phrase)s?)?|pwd|secret|token|'
   + '(?:secret[ _-]access|secret|api|auth|access|private|licen[cs]e|'
   + 'signing|encryption|master|security)[ _-]?keys?|'
   + '(?:access|recovery|backup|security)[ _-]?codes?|otp|pin|cvv';
const VALUE = '([^\\s"\'`]{4,})';
/** Quotes, bold marks and escapes, on either side of the ":". */
const MARKS = '["\'`*_\\\\]{0,4}';
/** ":", "=" and arrows, and the line between two cells of a table. */
const SET = `(${MARKS}\\s{0,9}(?::=|[=-]>|[→:=|])`
   + `${MARKS}\\s{0,9}${MARKS})`;

/** Places where a label comes first and its value after. */
const LABELLED: readonly RegExp[] = [
   // ----- "password: x", "**Password:** x", "| Password | x |", "db-pass=x"
   new RegExp('(?<![a-z0-9])((?:[a-z0-9]{1,30}[_-]){0,5}'
      + `(?:${LABELS})(?:[_-][a-z0-9]{1,30}){0,5})${SET}${VALUE}`, 'gi'),
   // ----- "dbPassword": "x"
   new RegExp('\\b([a-z][A-Za-z0-9]{0,40}(?:Password|Passwd|Secret|Token|'
      + `ApiKey|AccessKey|PrivateKey))${SET}${VALUE}`, 'g'),
   // ----- DBPASS=x
   new RegExp('(?<![A-Z0-9_])([A-Z0-9_]{0,40}(?:PASS|PWD|SECRET|TOKEN|KEY)'
      + `[A-Z0-9_]{0,40})(=["'\`]?)${VALUE}`, 'g'),
   // ----- "the otp is 482913", "the password for the wifi is: x"
   new RegExp(`\\b(${LABELS})((?:\\s+(?:for|to|of|on|at)`
      + '(?:\\s+[\\w\'’.-]+){1,4})?\\s+(?:(?:is|was)(?::\\s*|\\s+)|-\\s+)'
      + `${MARKS})${VALUE}`, 'gi'),
   // ----- "--password x"
   new RegExp(`(--(?:[a-z]+-){0,3}(?:${LABELS}))(\\s+["'\`]?)(?!-)${VALUE}`,
      'gi'),
   // ----- "login mira password hunter22"
   new RegExp('\\b(pass(?:word|code|wd|phrase)|pwd)(\\s+["\'`]?)'
      + '((?=\\S*[a-z])(?=\\S*\\d)[^\\s"\'`]{6,})', 'gi'),
];

/** Places where everything after the first group is the secret. */
const WHOLE: readonly RegExp[] = [
   // ----- user:password@host inside an address
   new RegExp('(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*://[^\\s:/@]*:)'
      + '[^\\s@/]+(?=@)', 'gi'),
   // ----- curl -u user:password
   /(\s(?:-u|--user)\s+["'`]?[^\s:"'`]{1,60}:)(?!\[)[^\s"'`]{3,}/g,
   // ----- mysql -pPASSWORD, with nothing between the two
   /(\bmysql\w{0,10}\s(?:[^\n|;&]{0,200}?\s)?-p)(?!\[)[^\s"'`]{3,}/g,
   /(\bsshpass\s{1,9}-p\s{0,9}["'`]?)(?!\[)[^\s"'`]{3,}/g,
   // ----- the key inside a web address
   new RegExp('([?&](?:key|sig|signature|auth|code)=)'
      + '(?=[^\\s&"\'`#]{0,80}\\d)[^\\s&"\'`#]{8,}', 'gi'),
   // ----- "user / pass: mira / x"
   new RegExp('\\b((?:user(?:name)?|login|e?mail|id)\\s?(?:[/&,+]|and)\\s?'
      + '(?:pass(?:word|code|wd)?|pwd)\\W{0,6}[:=]\\s{0,9})(?![\\s[])'
      + '[^\\n]{3,200}', 'gi'),
   // ----- a phrase is several words, so the line goes
   /\b((?:pass|seed|recovery|secret)[ _-]?phrase\W{0,6}[:=]\s*)\S[^\n]{7,300}/gi,
   /\b((?:otp|pin|cvv|cvc)\s+)\d{3,8}\b/gi,
];

/** Not a credential: the name of a variable, a row of stars. */
const HOLLOW = new RegExp('^(?:\\[secret|<[^>]*>|\\*+|\\$\\{[^}]*\\}?|'
   + '\\$[A-Z_][A-Z0-9_]*|\\$env:\\w+|%\\w+%|\\{\\{.*|process\\.env.*)$');
/** After "token is", an ordinary word is only a word. */
const WORD = /^(?:[a-z]+|[A-Z][a-z]+)$/;
/** After "password is", only these are. Anything else may be the password. */
const NOT_A_PASSWORD = new RegExp('^(?:string|true|false|null|undefined|none|'
   + 'field|text|input|hidden|visible|required|optional|needed|missing|empty|'
   + 'blank|wrong|incorrect|correct|invalid|valid|weak|strong|saved|stored|'
   + 'hashed|masked|encrypted|sent|shown|asked|changed|expired|reset|lost|'
   + 'different|same|still|never|always|also|only|just|what|where|with|from|'
   + 'your|this|that|there|here|unknown|protected|safe)$', 'i');
const ENDING = /[\\.,;:!?)\]}>*_|]+$/;

const PASSWORD = /pass(?:word|code|wd|phrase)|pwd|^pass$|^--/i;

/** True unless the value is an ordinary word in that place. */
function isSecret(label: string, value: string, strict: boolean): boolean {
   if (!value || HOLLOW.test(value)) return false;
   if (strict) return !NOT_A_PASSWORD.test(value);
   const count = /token/i.test(label) && /^\d+$/.test(value);
   return !count && !WORD.test(value) && !/\s/.test(value);
}

/** Mask one value that stands after its label. */
function mask(all: string, label: string, gap: string, value: string): string {
   const ending = ENDING.exec(value)?.[0] ?? '';
   const bare = value.slice(0, value.length - ending.length);
   // ----- "x=y" without spaces is a setting, never a sentence
   const strict = PASSWORD.test(label) || /^=\W?$/.test(gap);
   return isSecret(label, bare, strict)
      ? `${label}${gap}${MASK}${ending}` : all;
}

/** The line of dashes under the headings of a table. */
const RULER = new RegExp('^[ \\t]{0,9}\\|?(?:[ \\t]{0,9}:?-{2,}:?[ \\t]{0,9}'
   + '\\|)+(?:[ \\t]{0,9}:?-{2,}:?)?[ \\t\\r]{0,9}$', 'm');
/** A heading such as "Password" or "**Wifi password**". */
const HEADING = new RegExp(`^\\W{0,9}(?:[\\w-]{1,30} ){0,3}(${LABELS})\\W{0,9}$`,
   'i');

/** Mask the cells below a heading such as "Password", in every table. */
function hideColumns(text: string): string {
   if (!RULER.test(text)) return text;
   const lines = text.split('\n');
   let labels: string[] = [];
   return lines.map((line, i) => {
      if (!line.includes('|')) labels = [];
      if (RULER.test(line)) return line;
      const cells = line.split('|');
      if (RULER.test(lines[i + 1] ?? '')) {
         labels = cells.map((cell) => HEADING.exec(cell)?.[1] ?? '');
         return line;
      }
      return cells.map((cell, n) => {
         const label = labels[n];
         const value = cell.trim().replace(/^[*_`]{1,3}|[*_`]{1,3}$/g, '');
         return label && isSecret(label, value, PASSWORD.test(label))
            ? ` ${MASK} ` : cell;
      }).join('|');
   }).join('\n');
}

/** Return the text with anything that looks like a credential masked. */
export function hideSecrets(text: string): string {
   let out = hideColumns(text);
   for (const shape of SHAPES) out = out.replace(shape, MASK);
   for (const place of WHOLE) out = out.replace(place, `$1${MASK}`);
   for (const place of LABELLED) out = out.replace(place, mask);
   return out;
}
