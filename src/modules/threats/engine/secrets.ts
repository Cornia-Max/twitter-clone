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
