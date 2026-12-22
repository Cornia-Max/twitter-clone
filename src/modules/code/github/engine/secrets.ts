/** Shapes of the credentials people commit by accident. GitHub looks for them in every push to a public repository. */
const SHAPES: { issuer: string; pattern: RegExp }[] = [
  { issuer: 'GitHub Personal Access Token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36}\b/g },
  { issuer: 'Anthropic API Key', pattern: /\bsk-ant-[\w-]{20,}\b/g },
  { issuer: 'OpenAI API Key', pattern: /\bsk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/g },
  { issuer: 'Hugging Face User Access Token', pattern: /\bhf_[A-Za-z]{34}\b/g },
  { issuer: 'Amazon AWS Access Key ID', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { issuer: 'Google API Key', pattern: /\bAIza[\w-]{35}\b/g },
  { issuer: 'Stripe API Key', pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g },
  { issuer: 'Slack API Token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { issuer: 'Discord Bot Token', pattern: /\b[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,38}\b/g },
  {
    issuer: 'private key',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]{20,4000}?-----END/g
  }
];

export interface FoundSecret {
  issuer: string;
  secret: string;
}
export function findSecrets(text: string): FoundSecret[] {
  const found = new Map<string, string>();
  for (const { issuer, pattern } of SHAPES)
    for (const [secret] of text.matchAll(pattern)) if (!found.has(secret)) found.set(secret, issuer);
  return [...found].map(([secret, issuer]) => ({ issuer, secret })).slice(0, 20);
}
