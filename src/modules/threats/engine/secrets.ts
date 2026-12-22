/** Finds credentials in a text the way the scanners of the internet do. Pure. */

export interface Found {
  /** 'Hugging Face', 'AWS'… */
  issuer: string;
  secret: string;
}

interface Shape {
  issuer: string;
  pattern: RegExp;
  /** Least variety of characters. Placeholders like sk-xxxxxxxx have next to none. */
  variety?: number;
}

const SHAPES: Shape[] = [
  { issuer: 'Hugging Face', pattern: /\bhf_[A-Za-z]{34}\b/g },
  { issuer: 'Anthropic', pattern: /\bsk-ant-[\w-]{24,}/g },
  { issuer: 'OpenAI', pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}/g },
  { issuer: 'GitHub', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})\b/g },
  { issuer: 'AWS', pattern: /\b(?:AKIA|ASIA)[A-Z2-7]{16}\b/g, variety: 7 },
  { issuer: 'Google', pattern: /\bAIza[\w-]{35}/g },
  { issuer: 'Stripe', pattern: /\b[sr]k_live_[A-Za-z0-9]{24,}/g },
  { issuer: 'Slack', pattern: /\bxox[abprs]-[A-Za-z0-9-]{20,}/g },
  { issuer: 'Runpod', pattern: /\brpa_[A-Z0-9]{40,}\w*/g },
  { issuer: 'Spheron', pattern: /\bsai_pk_[a-f0-9]{64}\b/g },
  { issuer: 'Weights & Biases', pattern: /\bwandb_v1_\w{40,}/g },
  {
    issuer: 'SSH',
    pattern:
      /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----[A-Za-z0-9+/=\s\\n]{60,}-----END ([A-Z]+ )?PRIVATE KEY-----/g
  }
];

const variety = (text: string): number => new Set(text).size;

export function findSecrets(text: string): Found[] {
  const found = new Map<string, Found>();
  for (const { issuer, pattern, variety: least = 10 } of SHAPES)
    for (const [secret] of text.matchAll(pattern)) {
      const body = secret.replace(/^[A-Za-z]+[_-]/, '');
      // sk-ant-… also has the shape of an OpenAI key.
      if (variety(body) < least || /x{6}|\*{4}|\.{3}|example|your[_-]/i.test(secret)) continue;
      if (issuer === 'OpenAI' && secret.startsWith('sk-ant-')) continue;
      if (!found.has(secret)) found.set(secret, { issuer, secret });
    }
  return [...found.values()];
}

/** 'hf_Ab…9xYz': enough to recognise one's own key by. */
export const masked = (secret: string): string =>
  secret.startsWith('-----')
    ? 'a private key'
    : `${secret.slice(0, Math.min(10, secret.length >> 2))}…${secret.slice(-4)}`;

/**
 * The public half inside an unprotected OpenSSH private key, as it stands in authorized_keys. Null for keys with a
 * passphrase and for other formats: whoever finds one of those cannot tell what it opens.
 */
export function publicHalf(privateKey: string): string | null {
  const body = /BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END/.exec(privateKey)?.[1];
  if (!body) return null;
  try {
    const raw = atob(body.replace(/\\n|\s/g, ''));
    let at = 'openssh-key-v1\0'.length;
    if (raw.slice(0, at) !== 'openssh-key-v1\0') return null;
    const number = (): number => {
      const value = [0, 1, 2, 3].reduce((sum, i) => sum * 256 + raw.charCodeAt(at + i), 0);
      at += 4;
      return value;
    };
    const field = (): string => {
      const size = number();
      const value = raw.slice(at, at + size);
      at += size;
      return value;
    };
    const cipher = field();
    field();
    field();
    if (cipher !== 'none' || number() < 1) return null;
    const blob = field();
    return blob ? btoa(blob) : null;
  } catch {
    return null;
  }
}
