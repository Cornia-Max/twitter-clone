import { json } from './types';
import type { Template } from './types';

export const chat: Template = {
  id: 'ai-chatbot',
  name: 'AI Chatbot',
  description: 'Chat page with streaming answers from any API that speaks the OpenAI format.',
  framework: 'Vite',
  useCase: 'AI',
  env: [
    {
      key: 'OPENAI_API_KEY',
      hint: 'Key of the API that answers. It stays on the server.',
      placeholder: 'sk-or-v1-...',
      secret: true
    },
    {
      key: 'OPENAI_BASE_URL',
      hint: 'Address of the API, up to and including /v1.',
      placeholder: 'https://openrouter.ai/api/v1',
      fallback: 'https://openrouter.ai/api/v1'
    },
    {
      key: 'MODEL',
      hint: 'Model id as this API writes it.',
      placeholder: 'openai/gpt-4o-mini',
      fallback: 'openai/gpt-4o-mini'
    }
  ],
  tint: ['#101113', '#e2b04a'],
  files: {
    '/package.json': json({
      name: 'ai-chatbot',
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build' },
      dependencies: { react: '^19.1.0', 'react-dom': '^19.1.0' },
      devDependencies: { '@vitejs/plugin-react': '^4.5.0', typescript: '~5.8.0', vite: '^7.0.0' }
    }),
    '/vite.config.ts': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({ plugins: [react()] });
`,
    '/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <title>Chat</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    '/public/icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#101113"/><path fill="#e2b04a" d="M8 9h16v11h-9l-5 4v-4H8z"/></svg>`,
    '/src/main.tsx': `import { createRoot } from 'react-dom/client';
import { Chat } from './chat';
import './style.css';

createRoot(document.getElementById('root')!).render(<Chat />);
`,
    '/src/stream.ts': `export interface Message { role: 'user' | 'assistant'; content: string }

/** Sends the conversation and yields the answer piece by piece. */
export async function* ask(messages: Message[], signal: AbortSignal): AsyncGenerator<string> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
    signal
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message ?? \`The server answered with \${response.status}.\`);
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (rest + value).split('\\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
      const text = JSON.parse(line.slice(6)).choices?.[0]?.delta?.content;
      if (text) yield text;
    }
  }
}
`,
    '/src/chat.tsx': `import { useEffect, useRef, useState } from 'react';
import { ask } from './stream';
import type { FormEvent } from 'react';
import type { Message } from './stream';

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const question = text.trim();
    if (!question || running) return;
    const history: Message[] = [...messages, { role: 'user', content: question }];
    const abort = new AbortController();
    setText('');
    setError('');
    setRunning(abort);
    setMessages([...history, { role: 'assistant', content: '' }]);
    try {
      let answer = '';
      for await (const part of ask(history, abort.signal)) {
        answer += part;
        setMessages([...history, { role: 'assistant', content: answer }]);
      }
    } catch (problem) {
      if (!abort.signal.aborted) {
        setError(problem instanceof Error ? problem.message : 'Something went wrong.');
        setMessages(history);
      }
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="page">
      <header><img src="/icon.svg" alt="" width="26" height="26" /><b>Chat</b>{messages.length > 0 && <button onClick={() => setMessages([])}>New chat</button>}</header>
      <main>
        {messages.length === 0 && <h1>What do you want to know?</h1>}
        {messages.map((message, i) => <div key={i} className={message.role}>{message.content || <span className="wait" aria-label="Writing" />}</div>)}
        {error && <p className="error" role="alert">{error}</p>}
        <div ref={end} />
      </main>
      <form onSubmit={send}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask a question" aria-label="Your message" autoFocus />
        {running ? <button type="button" onClick={() => running.abort()}>Stop</button> : <button disabled={!text.trim()}>Send</button>}
      </form>
    </div>
  );
}
`,
    '/src/style.css': `:root { color-scheme: dark; --page: #101113; --card: #1b1d21; --line: #2c2f35; --ink: #eceae4; --soft: #9a9c9f; --accent: #e2b04a; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 16px/1.6 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; }
.page { display: grid; grid-template-rows: auto 1fr auto; height: 100dvh; max-width: 760px; margin: 0 auto; }
header { display: flex; align-items: center; gap: 10px; padding: 16px 20px; }
header button { margin-left: auto; }
main { overflow-y: auto; padding: 8px 20px 24px; display: flex; flex-direction: column; gap: 18px; }
h1 { margin: auto; font-size: 30px; font-weight: 500; letter-spacing: -0.02em; text-align: center; }
.user { align-self: flex-end; max-width: 82%; background: var(--card); border-radius: 18px 18px 4px 18px; padding: 10px 16px; white-space: pre-wrap; }
.assistant { white-space: pre-wrap; overflow-wrap: anywhere; }
.wait { display: inline-block; width: 9px; height: 18px; vertical-align: middle; background: var(--accent); animation: wait 1s steps(2) infinite; }
@keyframes wait { 50% { opacity: 0; } }
.error { color: #ff9d8a; margin: 0; }
form { display: flex; gap: 8px; margin: 0 20px 20px; padding: 6px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; }
form:focus-within { border-color: var(--accent); }
input { flex: 1; min-width: 0; background: none; border: 0; outline: 0; color: inherit; font: inherit; padding: 8px 10px; }
button { font: inherit; border: 1px solid var(--line); background: none; color: var(--soft); border-radius: 9px; padding: 6px 14px; cursor: pointer; }
form button { background: var(--accent); border-color: var(--accent); color: #1b1503; font-weight: 600; }
button:disabled { opacity: 0.45; cursor: default; }
`,
    '/api/chat.ts': `export const config = { supportsResponseStreaming: true };

/** Passes the conversation on to the API and its answer back. The key never reaches the browser. */
export async function POST(request: Request) {
  const { OPENAI_API_KEY, OPENAI_BASE_URL = 'https://openrouter.ai/api/v1', MODEL = 'openai/gpt-4o-mini' } = process.env;
  if (!OPENAI_API_KEY)
    return Response.json({ error: { message: 'OPENAI_API_KEY is not set for this deployment.' } }, { status: 500 });
  const { messages } = await request.json();
  const answer = await fetch(\`\${OPENAI_BASE_URL}/chat/completions\`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: \`Bearer \${OPENAI_API_KEY}\` },
    body: JSON.stringify({ model: MODEL, stream: true, messages: messages.slice(-20) })
  });
  if (!answer.ok) console.error('model API', answer.status);
  return new Response(answer.body, {
    status: answer.status,
    headers: { 'content-type': answer.headers.get('content-type') ?? 'text/event-stream', 'cache-control': 'no-store' }
  });
}
`,
    '/README.md': `# AI chatbot\n\nA React page and one function that calls \`/chat/completions\` of any API in the OpenAI format.\n\n| Variable | Meaning |\n| --- | --- |\n| \`OPENAI_API_KEY\` | Key of the API |\n| \`OPENAI_BASE_URL\` | Its address, up to \`/v1\` |\n| \`MODEL\` | Model id |\n`
  }
};
