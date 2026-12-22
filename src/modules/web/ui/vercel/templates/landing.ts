import type { Template } from './types';

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Product name</title>
    <meta name="description" content="One sentence about what it does and who it is for." />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <header>
      <a class="mark" href="/"><img src="/favicon.svg" alt="" width="24" height="24" />Product name</a>
      <nav><a href="#how">How it works</a><a href="#questions">Questions</a><a href="mailto:hello@example.com">Contact</a></nav>
    </header>
    <main>
      <section class="hero">
        <h1>Say what it does in one line.</h1>
        <p>Then say who it is for, and what changes for them on the first day.</p>
        <form id="signup">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="email" placeholder="you@company.com" required />
          <button>Get early access</button>
        </form>
        <p id="status" role="status"></p>
      </section>
      <section id="how">
        <h2>How it works</h2>
        <ol>
          <li><b>Connect</b><span>The first thing somebody does after signing up.</span></li>
          <li><b>Check</b><span>What they see a minute later.</span></li>
          <li><b>Share</b><span>The moment it becomes useful to their team.</span></li>
        </ol>
      </section>
      <section id="questions">
        <h2>Questions</h2>
        <details open><summary>What does it cost?</summary><p>Write the price here. People look for it first.</p></details>
        <details><summary>Where is my data?</summary><p>Say where it is stored and how it can be deleted.</p></details>
        <details><summary>How do I cancel?</summary><p>Say how, in one sentence.</p></details>
      </section>
    </main>
    <footer><span>Product name</span><a href="mailto:hello@example.com">hello@example.com</a></footer>
    <script src="/signup.js" defer></script>
  </body>
</html>
`;

const CSS = `:root {
  --ink: #16211d;
  --soft: #52605a;
  --paper: #f4f7f2;
  --line: #cfd9d1;
  --accent: #14694b;
}
* { box-sizing: border-box; margin: 0; }
html { scroll-behavior: smooth; }
body { font: 17px/1.55 'Avenir Next', 'Segoe UI', Helvetica, Arial, sans-serif; color: var(--ink); background: var(--paper); }
header, main, footer { max-width: 940px; margin: 0 auto; padding: 0 24px; }
header { display: flex; align-items: center; justify-content: space-between; height: 76px; }
.mark { display: flex; align-items: center; gap: 10px; font-weight: 650; text-decoration: none; color: inherit; }
nav { display: flex; gap: 24px; }
nav a, footer a { color: var(--soft); text-decoration: none; }
nav a:hover, footer a:hover { color: var(--ink); }
.hero { padding: 88px 0 96px; max-width: 640px; }
h1 { font-size: clamp(38px, 8vw, 66px); line-height: 1.02; letter-spacing: -0.035em; font-weight: 640; text-wrap: balance; }
.hero > p { margin-top: 20px; font-size: 20px; color: var(--soft); }
form { display: grid; grid-template-columns: 1fr auto; gap: 8px; margin-top: 36px; max-width: 460px; }
label { grid-column: 1 / -1; font-size: 15px; }
input, button { font: inherit; height: 48px; border-radius: 8px; border: 1px solid var(--line); padding: 0 14px; min-width: 0; }
input:focus-visible, button:focus-visible, a:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
button { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; cursor: pointer; }
button:hover { filter: brightness(1.12); }
#status { min-height: 1.6em; font-size: 16px; }
section { padding: 56px 0; border-top: 1px solid var(--line); }
.hero { border: 0; }
h2 { font-size: 28px; letter-spacing: -0.02em; }
ol { list-style: none; padding: 0; margin-top: 28px; display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 32px; }
li b { display: block; font-size: 19px; }
li span, details p { color: var(--soft); }
details { border-bottom: 1px solid var(--line); padding: 16px 0; }
summary { cursor: pointer; font-weight: 600; }
details p { margin-top: 8px; }
footer { display: flex; justify-content: space-between; padding-top: 28px; padding-bottom: 40px; border-top: 1px solid var(--line); font-size: 15px; color: var(--soft); }
@media (max-width: 560px) { nav a:not(:last-child) { display: none; } .hero { padding: 48px 0 64px; } form { grid-template-columns: 1fr; } }
`;

const SCRIPT = `const form = document.querySelector('#signup');
const status = document.querySelector('#status');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const response = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: form.email.value })
    });
    const { message } = await response.json();
    status.textContent = message;
    if (response.ok) form.reset();
  } catch {
    status.textContent = 'That did not work. Please try again.';
  } finally {
    button.disabled = false;
  }
});
`;

const API = `// Every signup appears in the runtime logs of the project. Connect a database or a mailing list here.
export default function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Use POST.' });
  const email = String(req.body?.email ?? '').trim();
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return res.status(400).json({ message: 'That address does not look right.' });
  console.log('signup', email);
  res.status(200).json({ message: 'Thank you. We will write to ' + email + '.' });
}
`;

export const landing: Template = {
  id: 'landing-page',
  name: 'Landing Page',
  description: 'One page in plain HTML and CSS with a signup form and a function behind it.',
  framework: 'Other',
  useCase: 'Marketing Sites',
  env: [],
  tint: ['#f4f7f2', '#14694b'],
  files: {
    '/index.html': HTML,
    '/styles.css': CSS,
    '/signup.js': SCRIPT,
    '/api/signup.js': API,
    '/favicon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="#14694b" d="M4 8a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v7H4z"/><path fill="#8fbfa8" d="M4 18h24v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/></svg>`,
    '/README.md': `# Landing page\n\nPlain HTML, CSS and one function (\`api/signup.js\`). No build step.\n\nChange the text in \`index.html\` and the colours at the top of \`styles.css\`.\n`
  }
};
