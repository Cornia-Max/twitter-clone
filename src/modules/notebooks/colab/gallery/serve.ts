import { makeNotebook } from './make';
import type { Example } from './make';

const file = (): ReturnType<typeof makeNotebook> =>
  makeNotebook('serve', [
    [
      'text',
      `
# Serve a model and call its API

An API for a model is a program that waits for a request, runs the model and answers in JSON. Here is a small one in the format that chat clients expect, with a key, input checks and usage numbers.
`
    ],
    [
      'text',
      `
## 1. A model

Something quick, so that the server is the interesting part: a character model that counts which letter follows the last three. It goes into a file of its own, because the server will be a separate program.
`
    ],
    [
      'code',
      `
%%writefile model.py
import collections, random, urllib.request

url = 'https://raw.githubusercontent.com/karpathy/char-rnn/master/data/tinyshakespeare/input.txt'
text = urllib.request.urlopen(url).read().decode()[:200_000]
ORDER = 3
table = collections.defaultdict(collections.Counter)
for i in range(len(text) - ORDER):
    table[text[i:i + ORDER]][text[i + ORDER]] += 1

def complete(prompt, max_tokens, seed=None):
    draw = random.Random(seed)
    out = prompt[-ORDER:]
    for _ in range(max_tokens):
        options = table.get(out[-ORDER:]) or table['\\n\\nA']
        out += draw.choices(list(options), options.values())[0]
    return out[min(len(prompt), ORDER):]
`
    ],
    [
      'code',
      `
from model import complete

print(complete('KING', 120, seed=1))
`
    ],
    [
      'text',
      `
## 2. The server

The handler answers \`POST /v1/completions\`. It refuses calls without the key and says what is wrong with a bad request. The key comes from the environment, so it is not written down in the code.
`
    ],
    [
      'code',
      `
%%writefile server.py
import json, os
from http.server import BaseHTTPRequestHandler, HTTPServer
from model import complete

API_KEY = os.environ['API_KEY']

class Api(BaseHTTPRequestHandler):
    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != '/v1/completions':
            return self.reply(404, {'error': {'message': f'No such route: {self.path}'}})
        if self.headers.get('Authorization') != f'Bearer {API_KEY}':
            return self.reply(401, {'error': {'message': 'Incorrect API key provided.'}})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
            prompt, limit = str(body['prompt']), int(body.get('max_tokens', 64))
        except (ValueError, KeyError):
            return self.reply(400, {'error': {'message': 'Send JSON with a "prompt".'}})
        if not 1 <= limit <= 500:
            return self.reply(400, {'error': {'message': 'max_tokens must be between 1 and 500.'}})
        answer = complete(prompt, limit, body.get('seed'))
        self.reply(200, {
            'object': 'text_completion', 'model': 'shakespeare-3gram',
            'choices': [{'index': 0, 'text': answer, 'finish_reason': 'length'}],
            'usage': {'prompt_tokens': len(prompt), 'completion_tokens': limit, 'total_tokens': len(prompt) + limit},
        })


HTTPServer(('0.0.0.0', 8000), Api).serve_forever()
`
    ],
    ['text', '## 3. Start it\n\nThe server runs next to the notebook, and what it prints goes to a file.'],
    [
      'code',
      `
import os, secrets, subprocess, time
import requests

API_KEY = 'sk-' + secrets.token_hex(12)
log = open('server.log', 'w')
server = subprocess.Popen(['python', 'server.py'], env={**os.environ, 'API_KEY': API_KEY},
                          stdout=log, stderr=subprocess.STDOUT)
for _ in range(60):
    try:
        requests.get('http://localhost:8000', timeout=5)
        print('listening on http://localhost:8000')
        break
    except requests.ConnectionError:
        time.sleep(1)
else:
    print(open('server.log').read())
`
    ],
    ['text', '## 4. Call it'],
    [
      'code',
      `

def ask(**body):
    return requests.post('http://localhost:8000/v1/completions', json=body,
                         headers={'Authorization': f'Bearer {API_KEY}'})

answer = ask(prompt='The king ', max_tokens=160, seed=7)
print(answer.status_code)
print(answer.json()['choices'][0]['text'])
answer.json()['usage']
`
    ],
    ['text', 'Try the ways it can go wrong too. A client has to be able to tell them apart:'],
    [
      'code',
      `
print(requests.post('http://localhost:8000/v1/completions', json={'prompt': 'hi'}).json())
print(ask(max_tokens=5).json())
print(ask(prompt='hi', max_tokens=9999).json())
`
    ],
    ['text', '## 5. How fast is it?'],
    [
      'code',
      `
import numpy as np

times = []
for i in range(20):
    started = time.perf_counter()
    ask(prompt='To be', max_tokens=100, seed=i)
    times.append(time.perf_counter() - started)
times = np.array(times) * 1000
print(f'median {np.median(times):.0f} ms, 95th percentile {np.percentile(times, 95):.0f} ms, '
      f'{100 / np.mean(times) * 1000:,.0f} characters per second')
`
    ],
    [
      'code',
      `
server.terminate()
server.wait()
!tail -n 5 server.log
`
    ],
    [
      'text',
      `
A server in a notebook stops with the runtime. To keep one running, copy the two files to a machine you rent and start it there. Then the port of that machine is the address of your API.
`
    ]
  ]);

export const serve: Example = {
  id: 'serve',
  title: 'Serve a model and call its API.ipynb',
  summary: 'An HTTP endpoint with a key, input checks, usage numbers and a speed test',
  file
};
