/** What an OpenSSH configuration allows. As in sshd, the first value of an option counts. Pure. */
export function acceptsPasswords(files: string[], user: string): boolean {
  const options = new Map<string, string>();
  for (const line of files.join('\n').split('\n')) {
    const [name, value] = line.replace(/#.*/, '').trim().split(/\s+/);
    // What follows a Match block holds only for some.
    if (/^match$/i.test(name)) break;
    if (value && !options.has(name.toLowerCase())) options.set(name.toLowerCase(), value.toLowerCase());
  }
  if (options.get('passwordauthentication') !== 'yes') return false;
  return user !== 'root' || options.get('permitrootlogin') === 'yes';
}
