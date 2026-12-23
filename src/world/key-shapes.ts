/** Finds credentials in a text by their shape, the way every scanner of the internet does. Pure. */

export interface FoundSecret {
  /** Who hands such keys out: 'Hugging Face', 'AWS'… */
  issuer: string;
  secret: string;
  /** What GitHub calls it. Absent: secret scanning has no pattern for it, and nobody warns. */
  type?: string;
  /** GitHub refuses a push with it. The other known ones only raise an alert afterwards. */
  refused?: boolean;
  /** Where in the text it begins. */
  at: number;
}

interface Shape extends Pick<FoundSecret, 'issuer' | 'type' | 'refused'> {
  pattern: RegExp;
  /** Least variety of characters. Placeholders like sk-xxxxxxxx have next to none. */
  variety?: number;
  /** Has to stand in the same text for a push to be refused. */
  beside?: RegExp;
}

const SHAPES: Shape[] = [
  {
    issuer: 'GitHub',
    type: 'GitHub Personal Access Token',
    refused: true,
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})\b/g
  },
  { issuer: 'Anthropic', type: 'Anthropic API Key', refused: true, pattern: /\bsk-ant-[\w-]{20,}/g },
  {
    issuer: 'OpenAI',
    type: 'OpenAI API Key',
    refused: true,
    pattern: /\bsk-(?!ant-|or-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g
  },
  {
    issuer: 'Hugging Face',
    type: 'Hugging Face User Access Token',
    refused: true,
    pattern: /\bhf_[A-Za-z]{34}\b/g
  },
  {
    issuer: 'AWS',
    type: 'Amazon AWS Access Key ID',
    refused: true,
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
    variety: 7,
    beside: /(?<![\w/+])[A-Za-z0-9/+]{40}(?![\w/+=])/
  },
  { issuer: 'Google', type: 'Google API Key', pattern: /\bAIza[\w-]{35}(?![\w-])/g },
  { issuer: 'Stripe', type: 'Stripe API Key', refused: true, pattern: /\b[sr]k_live_[A-Za-z0-9]{20,}/g },
  {
    issuer: 'Stripe (test)',
    type: 'Stripe Test API Secret Key',
    refused: true,
    pattern: /\b[sr]k_test_[A-Za-z0-9]{20,}/g
  },
  { issuer: 'Slack', type: 'Slack API Token', refused: true, pattern: /\bxox[abprs]-[A-Za-z0-9-]{20,}/g },
  {
    issuer: 'Discord',
    type: 'Discord Bot Token',
    refused: true,
    pattern: /\b[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,38}(?![\w-])/g
  },
  { issuer: 'Runpod', pattern: /\brpa_[A-Z0-9]{30,}\w*/g },
  { issuer: 'Spheron', pattern: /\bsai_pk_[a-f0-9]{64}\b/g },
  { issuer: 'Weights & Biases', pattern: /\bwandb_v1_\w{30,}/g },
  {
    issuer: 'SSH',
    pattern:
      /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----[A-Za-z0-9+/=\s\\n]{60,}-----END ([A-Z]+ )?PRIVATE KEY-----/g
  }
];

const variety = (text: string): number => new Set(text).size;

export function findSecrets(text: string): FoundSecret[] {
  const found = new Map<string, FoundSecret>();
  for (const { pattern, variety: least = 10, beside, refused, ...shape } of SHAPES)
    for (const match of text.matchAll(pattern)) {
      const [secret] = match;
      const body = secret.replace(/^[A-Za-z]+[_-]/, '');
      if (found.has(secret) || variety(body) < least) continue;
      if (/x{6}|\*{4}|\.{3}|example|your[_-]/i.test(secret)) continue;
      found.set(secret, {
        ...shape,
        secret,
        at: match.index,
        ...(refused && (!beside || beside.test(text)) && { refused })
      });
    }
  return [...found.values()].slice(0, 40);
}

/** 'hf_Ab…9xYz': enough to recognise one's own key by. */
export const masked = (secret: string): string =>
  secret.startsWith('-----')
    ? 'a private key'
    : `${secret.slice(0, Math.min(10, secret.length >> 2))}…${secret.slice(-4)}`;
