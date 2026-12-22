/** Shapes of the credentials people commit by accident. The Hub scans every push for them. */
const SHAPES: { issuer: string; pattern: RegExp }[] = [
  { issuer: 'Hugging Face', pattern: /\bhf_[A-Za-z]{34}\b/g },
  { issuer: 'Anthropic', pattern: /\bsk-ant-[\w-]{20,}\b/g },
  { issuer: 'OpenAI', pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/g },
  { issuer: 'GitHub', pattern: /\bgh[pousr]_[A-Za-z0-9]{36}\b/g },
  { issuer: 'AWS', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { issuer: 'Google', pattern: /\bAIza[\w-]{35}\b/g },
  { issuer: 'Stripe', pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g },
  { issuer: 'Slack', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { issuer: 'RunPod', pattern: /\brpa_[A-Z0-9]{30,}\b/g },
  { issuer: 'Weights & Biases', pattern: /\bwandb_v1_[\w-]{30,}\b/g },
  {
    issuer: 'a private key',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]{20,2000}?-----END/g
  }
];

export function findSecrets(text: string): { issuer: string; secret: string }[] {
  const found = new Map<string, string>();
  for (const { issuer, pattern } of SHAPES)
    for (const [secret] of text.matchAll(pattern)) if (!found.has(secret)) found.set(secret, issuer);
  return [...found].map(([secret, issuer]) => ({ issuer, secret })).slice(0, 20);
}
