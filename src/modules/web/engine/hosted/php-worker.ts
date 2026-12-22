/**
 * PHP 8.4 as WebAssembly in a worker of its own. Plain JavaScript on purpose: it is shipped as text into a frame that
 * has an origin of its own, may load nothing but the interpreter and can reach neither the world nor the network.
 */

const CDN = 'https://cdn.jsdelivr.net/npm/';
export const PHP_BASE = `${CDN}php-wasm@0.2.0/`;
/** What nearly every script expects, SQLite as its database. */
const EXTENSIONS = ['sqlite', 'mbstring'].map((name) => `${CDN}php-wasm-${name}@0.2.0/`);

/** Sets up a request the way a web server does. `php://input` and $_FILES are not known to the embedded build. */
const PRELUDE = String.raw`
$__r = json_decode(file_get_contents('/request.json'), true);
$_SERVER = $__r['server'] + $_SERVER; $_GET = $_POST = $_COOKIE = $_FILES = []; $_ENV = [];
parse_str($__r['server']['QUERY_STRING'], $_GET);
$_COOKIE = $__r['cookies']; $_POST = $__r['post']; $_FILES = $__r['files'];
if ($__r['form'] !== null) parse_str($__r['form'], $_POST);
$_REQUEST = $_GET + $_POST;
class __Php { public $context; private $h;
  function stream_open($p, $m, $o, &$x) { if (strtolower($p) === 'php://input') { $this->h = fopen('/request.body', 'rb'); return true; }
    stream_wrapper_restore('php'); $this->h = @fopen($p, $m); stream_wrapper_unregister('php'); stream_wrapper_register('php', '__Php'); return (bool) $this->h; }
  function stream_read($n) { return fread($this->h, $n); } function stream_write($d) { return fwrite($this->h, $d); }
  function stream_eof() { return feof($this->h); } function stream_tell() { return ftell($this->h); }
  function stream_seek($o, $w) { return fseek($this->h, $o, $w) === 0; } function stream_stat() { return fstat($this->h); }
  function stream_flush() { return fflush($this->h); } function stream_close() { fclose($this->h); }
  function stream_truncate($n) { return ftruncate($this->h, $n); } function stream_set_option($a, $b, $c) { return false; } }
stream_wrapper_unregister('php'); stream_wrapper_register('php', '__Php');
function __end() { if (session_status() === PHP_SESSION_ACTIVE) session_write_close(); while (ob_get_level()) ob_end_flush();
  file_put_contents('/response.json', json_encode(['status' => http_response_code() ?: 200, 'headers' => headers_list(), 'error' => error_get_last()])); chdir('/'); }
// Everything that is printed ends up here, also what is flushed early. It counts as not sent, so headers still work.
ob_start(static function ($text) { file_put_contents('/response.body', $text, FILE_APPEND); return ''; });
// Registered while the others run, so that it is the last one.
register_shutdown_function(static fn () => register_shutdown_function('__end'));
ini_set('session.save_path', '/tmp'); ini_set('display_errors', $__r['display'] ? '1' : '0'); ini_set('html_errors', '1');
date_default_timezone_set('UTC'); chdir(dirname($_SERVER['SCRIPT_FILENAME'])); unset($__r);
class __Exit extends Exception { function __construct($out = '') { if (is_string($out)) echo $out; } }
(static function () { try { require $_SERVER['SCRIPT_FILENAME']; } catch (__Exit) {} })();
`;

export const PHP_WORKER = String.raw`
const BASE = ${JSON.stringify(PHP_BASE)}, EXTENSIONS = ${JSON.stringify(EXTENSIONS)}, PRELUDE = ${JSON.stringify(PRELUDE)};
// The build is meant for a page and looks at these while it starts.
self.document ??= { baseURI: BASE, currentScript: null }; self.window ??= self;
let ready, php, printed = '';
const start = () => (ready ??= (async () => {
  const { PhpBase } = await import(BASE + 'PhpBase.mjs');
  const sharedLibs = await Promise.all(EXTENSIONS.map((at) => import(at + '8.4.mjs')));
  const it = new PhpBase(import(BASE + 'php8.4-web.mjs'), { version: '8.4', autoTransaction: false, sharedLibs, locateFile: (name) => (/wasm$/.test(name) ? BASE + name : undefined) });
  it.addEventListener('output', (e) => { printed += e.detail; });
  it.addEventListener('error', (e) => { printed += e.detail; });
  php = await it.binary;
  return it;
})());
// "exit" ends this build for good instead of the request, so it becomes something that ends the request alone.
const plain = (code) => {
  const parts = /(\?>[\s\S]*?(?:<\?(?:php|=)|$)|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*?(?=\?>|\n|$)|#(?!\[)[^\n]*?(?=\?>|\n|$)|<<<\s*(['"]?)(\w+)\2\r?\n[\s\S]*?\n\s*\3\b)|(->|::|\$|\bfunction\s+|\bconst\s+)?\\?\b(?:exit|die)\b(?!\s*(?:=>|:|=))/gi;
  const from = code.search(/<\?(?:php|=)/);
  return from < 0 ? code : code.slice(0, from) + code.slice(from).replace(parts, (all, skip, a, b, member) => (skip !== undefined || member ? all : 'throw new \\__Exit'));
};
const seen = new Map();
const folder = (path) => { let at = ''; for (const part of path.split('/').slice(1)) { at += '/' + part; if (!php.FS.analyzePath(at).exists) php.FS.mkdir(at); } };
const walk = (dir, visit) => { for (const name of php.FS.readdir(dir)) { if (name === '.' || name === '..') continue; const path = dir + '/' + name; const stat = php.FS.stat(path); if (php.FS.isDir(stat.mode)) { visit(path, null, stat); walk(path, visit); } else visit(path, () => php.FS.readFile(path), stat); } };
const key = (stat) => stat.size + ':' + stat.mtime.getTime();
let turn = Promise.resolve();
self.onmessage = ({ data }) => { turn = turn.then(() => answerTo(data)); };
const answerTo = async (data) => {
  const { id, home, files, gone, request, body } = data;
  try {
    const it = await start();
    folder(home);
    for (const path of gone) try { const s = php.FS.stat(path); php.FS.isDir(s.mode) ? php.FS.rmdir(path) : php.FS.unlink(path); seen.delete(path); } catch {}
    for (const file of files) {
      if (!file.data) { folder(file.path); continue; }
      folder(file.path.slice(0, file.path.lastIndexOf('/')));
      php.FS.writeFile(file.path, /\.(php\d?|phtml|inc)$/i.test(file.path) ? plain(new TextDecoder().decode(file.data)) : file.data);
    }
    walk(home, (path, read, stat) => seen.set(path, read ? key(stat) : 'dir'));
    php.FS.writeFile('/request.json', JSON.stringify(request));
    php.FS.writeFile('/request.body', body);
    for (const file of request.uploads) php.FS.writeFile(file.path, file.data);
    for (const name of ['/response.json', '/response.body']) try { php.FS.unlink(name); } catch {}
    printed = '';
    let crash = '';
    try { await it.run('<?php ' + PRELUDE); } catch (error) { crash = String(error); }
    // The next request starts from nothing, as each request does. This also runs the end of a script that called exit.
    // The extensions are looked for from the current folder when it does.
    php.FS.chdir('/');
    try { await it.refresh(); } catch (error) { crash ||= String(error); }
    let answer = { status: 500, headers: [], error: { message: crash || printed || 'The script ended without an answer.' } }, out = new Uint8Array();
    try { answer = JSON.parse(php.FS.readFile('/response.json', { encoding: 'utf8' })); out = php.FS.readFile('/response.body'); } catch {}
    const changed = [], left = new Set();
    walk(home, (path, read, stat) => { left.add(path); const now = read ? key(stat) : 'dir'; if (seen.get(path) !== now) { changed.push({ path, data: read ? read() : null }); seen.set(path, now); } });
    const removed = [...seen.keys()].filter((path) => path.startsWith(home + '/') && !left.has(path));
    for (const path of removed) seen.delete(path);
    // Should it have lost its extensions, the next request gets a new interpreter, started right away.
    try { php.FS.unlink('/whole'); } catch {}
    try { await it.run("<?php if (extension_loaded('mbstring')) touch('/whole');"); await it.refresh(); } catch {}
    const again = !php.FS.analyzePath('/whole').exists;
    if (again) { ready = undefined; seen.clear(); start().catch(() => {}); }
    postMessage({ id, answer, body: out, printed, changed, removed, again });
  } catch (error) { postMessage({ id, failed: String((error && error.message) || error) }); }
};
`;

const ALLOWED = [PHP_BASE, ...EXTENSIONS].join(' ');

export const PHP_FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${ALLOWED}; worker-src blob:; connect-src ${ALLOWED} data:">
<script>
let worker;
const source = URL.createObjectURL(new Blob([${JSON.stringify(PHP_WORKER).replace(/</g, '\\u003c')}], { type: 'text/javascript' }));
addEventListener('message', ({ data }) => {
  if (data.kill) { worker?.terminate(); worker = undefined; return; }
  if (!worker) { worker = new Worker(source); worker.onmessage = (e) => parent.postMessage(e.data, '*'); worker.onerror = (e) => parent.postMessage({ failed: e.message || 'The interpreter could not be started.' }, '*'); }
  worker.postMessage(data);
});
parent.postMessage({ ready: true }, '*');
</script>`;
