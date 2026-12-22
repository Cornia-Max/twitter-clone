/** Options of curl 8.5 by the category `curl --help <category>` prints them in. Installers look there for what it can do. */
const OPTIONS: [string, string, string][] = [
  ['     --cacert <file>', 'CA certificate to verify peer against', 'tls'],
  ['     --capath <dir>', 'CA directory to verify peer against', 'tls'],
  ['     --ciphers <list of ciphers>', 'SSL ciphers to use', 'tls'],
  ['     --compressed', 'Request compressed response', 'http'],
  ['     --connect-timeout <fractional seconds>', 'Maximum time allowed for connection', 'connection'],
  [' -C, --continue-at <offset>', 'Resumed transfer offset', 'connection'],
  [' -b, --cookie <data|filename>', 'Send cookies from string/file', 'http'],
  [' -c, --cookie-jar <filename>', 'Write cookies to <filename> after operation', 'http'],
  ['     --create-dirs', 'Create necessary local directory hierarchy', 'curl'],
  [' -d, --data <data>', 'HTTP POST data', 'important http post upload'],
  ['     --data-binary <data>', 'HTTP POST binary data', 'http post upload'],
  ['     --data-raw <data>', "HTTP POST data, '@' allowed", 'http post upload'],
  ['     --data-urlencode <data>', 'HTTP POST data URL encoded', 'http post upload'],
  [' -f, --fail', 'Fail fast with no output on HTTP errors', 'important http'],
  ['     --fail-with-body', 'Fail on HTTP errors but save the body', 'http output'],
  [' -F, --form <name=content>', 'Specify multipart MIME data', 'http upload'],
  [' -G, --get', 'Put the post data in the URL and use GET', 'http upload'],
  [' -I, --head', 'Show document info only', 'http ftp file'],
  [' -H, --header <header/@file>', 'Pass custom header(s) to server', 'http imap smtp'],
  [' -h, --help <category>', 'Get help for commands', 'important curl'],
  ['     --http1.1', 'Use HTTP 1.1', 'http'],
  ['     --http2', 'Use HTTP/2', 'http'],
  [' -i, --include', 'Include protocol response headers in the output', 'important verbose'],
  [' -k, --insecure', 'Allow insecure server connections', 'tls sftp scp'],
  ['     --json <data>', 'HTTP POST JSON', 'http post upload'],
  [' -L, --location', 'Follow redirects', 'http'],
  [' -m, --max-time <fractional seconds>', 'Maximum time allowed for transfer', 'connection'],
  ['     --no-progress-meter', 'Do not show the progress meter', 'verbose'],
  ['     --oauth2-bearer <token>', 'OAuth 2 Bearer Token', 'auth'],
  [' -o, --output <file>', 'Write to file instead of stdout', 'important curl'],
  ['     --output-dir <dir>', 'Directory to save files in', 'curl'],
  ['     --proto <protocols>', 'Enable/disable PROTOCOLS', 'connection curl'],
  [' -r, --range <range>', 'Retrieve only the bytes within RANGE', 'http ftp sftp file'],
  [' -e, --referer <URL>', 'Referrer URL', 'http'],
  [' -O, --remote-name', 'Write output to a file named as the remote file', 'important output'],
  [' -X, --request <method>', 'Specify request method to use', 'connection'],
  ['     --retry <num>', 'Retry request if transient problems occur', 'curl'],
  ['     --retry-all-errors', 'Retry all errors (use with --retry)', 'curl'],
  ['     --retry-connrefused', 'Retry on connection refused (use with --retry)', 'curl'],
  ['     --retry-delay <seconds>', 'Wait time between retries', 'curl'],
  [' -S, --show-error', 'Show error even when -s is used', 'curl'],
  [' -s, --silent', 'Silent mode', 'important verbose'],
  ['     --tls-max <VERSION>', 'Set maximum allowed TLS version', 'tls'],
  ['     --tls13-ciphers <ciphersuite list>', 'TLS 1.3 cipher suites to use', 'tls'],
  ['     --tlsv1.2', 'Use TLSv1.2 or greater', 'tls'],
  ['     --tlsv1.3', 'Use TLSv1.3 or greater', 'tls'],
  [' -T, --upload-file <file>', 'Transfer local FILE to destination', 'important upload'],
  [' -u, --user <user:password>', 'Server user and password', 'important auth'],
  [' -A, --user-agent <name>', 'Send User-Agent <name> to server', 'important http'],
  [' -v, --verbose', 'Make the operation more talkative', 'important verbose'],
  [' -V, --version', 'Show version number and quit', 'important curl'],
  [' -w, --write-out <format>', 'Use output FORMAT after completion', 'verbose']
];
const CATEGORIES: Record<string, string> = {
  auth: 'Different types of authentication methods',
  connection: 'Low level networking operations',
  curl: 'The command line tool itself',
  http: 'HTTP and HTTPS protocol options',
  important: 'Important options for getting started',
  output: 'Filesystem output',
  post: 'HTTP Post specific options',
  tls: 'All TLS/SSL related options',
  upload: 'All options for uploads',
  verbose: 'Options related to any kind of command line output of curl'
};

export function curlHelp(category?: string): string {
  const name = category?.toLowerCase();
  const categories = Object.entries(CATEGORIES)
    .map(([key, text]) => ` ${key.padEnd(12)}${text}`)
    .join('\n');
  if (name === 'category') return categories;
  if (name && name !== 'all' && !CATEGORIES[name])
    return `Invalid category provided, here is a list of all categories:\n\n${categories}`;
  const lines = OPTIONS.filter(
    ([, , where]) => name === 'all' || where.split(' ').includes(name ?? 'important')
  ).map(([option, text]) => `${option.padEnd(name === 'all' ? 45 : 33)} ${text}`);
  const list = `Usage: curl [options...] <url>\n${lines.join('\n')}`;
  if (name === 'all') return list;
  if (name) return `${name}: ${CATEGORIES[name]}\n${lines.join('\n')}`;
  return `${list}\n\nThis is not the full help, this menu is stripped into categories.\nUse "--help category" to get an overview of all categories.\nFor all options use the manual or "--help all".`;
}
