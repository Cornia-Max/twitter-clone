import { useState } from 'react';
import { CodeBlock } from '@/ui/code-block';
import { Modal, Pills } from '../kit';
import type { Answerer } from '../../engine/endpoints/kinds';

type Language = 'python' | 'openai' | 'js' | 'curl';
const LANGUAGES: { id: Language; label: string; code: string }[] = [
  { id: 'python', label: 'Python', code: 'python' },
  { id: 'openai', label: 'openai', code: 'python' },
  { id: 'js', label: 'JavaScript', code: 'javascript' },
  { id: 'curl', label: 'cURL', code: 'bash' }
];

const INPUTS: Record<string, string> = {
  'question-answering':
    '{"question": "Where do I live?", "context": "My name is Wolfgang and I live in Berlin"}',
  'text-generation': '"Once upon a time,"'
};

/** What huggingface_hub calls it. */
const CALLS: Record<string, string> = {
  'text-generation': 'text_generation("Once upon a time,", max_new_tokens=40)',
  'text-classification': 'text_classification("I like you. I love you")',
  'zero-shot-classification':
    'zero_shot_classification("I like you. I love you", candidate_labels=["love", "anger"])',
  summarization:
    'summarization("The tower is 324 metres tall, about the same height as an 81-storey building.")',
  translation: 'translation("My name is Wolfgang and I live in Berlin")',
  'question-answering':
    'question_answering(question="Where do I live?", context="My name is Wolfgang and I live in Berlin")'
};

/** Code that works as it stands in this world: in Termux, on a rented machine, on a website. */
export function codeFor(
  model: Pick<Answerer, 'id' | 'chat' | 'task' | 'handler'>,
  language: Language,
  /** An endpoint's own address. Without it the router is asked. */
  url?: string,
  provider?: string
): string {
  const chatUrl = url ? `${url}/v1` : 'https://router.huggingface.co/v1';
  const plainUrl = url ?? `https://router.huggingface.co/hf-inference/models/${model.id}`;
  const name = provider && !url ? `${model.id}:${provider}` : model.id;
  const given = INPUTS[model.task] ?? '"I like you. I love you"';
  const rest =
    model.task === 'zero-shot-classification'
      ? ', "parameters": {"candidate_labels": ["love", "anger"]}'
      : '';
  if (model.chat)
    switch (language) {
      case 'python':
        return `import os
from huggingface_hub import InferenceClient

client = InferenceClient(${url ? `base_url="${url}/v1/"` : `base_url="${chatUrl}"`}, api_key=os.environ["HF_TOKEN"])

answer = client.chat.completions.create(
    model="${name}",
    messages=[{"role": "user", "content": "What is the capital of France?"}],
)
print(answer.choices[0].message.content)`;
      case 'openai':
        return `import os
from openai import OpenAI

client = OpenAI(base_url="${chatUrl}", api_key=os.environ["HF_TOKEN"])

stream = client.chat.completions.create(
    model="${name}",
    messages=[{"role": "user", "content": "What is the capital of France?"}],
    stream=True,
)
for chunk in stream:
    if chunk.choices:
        print(chunk.choices[0].delta.content or "", end="", flush=True)
print()`;
      case 'js':
        return `const response = await fetch("${chatUrl}/chat/completions", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.HF_TOKEN}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "${name}",
    messages: [{ role: "user", content: "What is the capital of France?" }],
  }),
});
const answer = await response.json();
console.log(answer.choices[0].message.content);`;
      case 'curl':
        return `curl ${chatUrl}/chat/completions \\
  -H "Authorization: Bearer $HF_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${name}",
    "messages": [{"role": "user", "content": "What is the capital of France?"}]
  }'`;
    }
  switch (language) {
    case 'python':
    case 'openai': {
      const call = model.handler ? undefined : CALLS[model.task];
      if (call)
        return `import os
from huggingface_hub import InferenceClient

client = InferenceClient(${url ? `model="${url}"` : `model="${model.id}", provider="hf-inference"`}, api_key=os.environ["HF_TOKEN"])

print(client.${call})`;
      return `import os
import requests

answer = requests.post(
    "${plainUrl}",
    headers={"Authorization": f"Bearer {os.environ['HF_TOKEN']}"},
    json={"inputs": ${given}${rest}},
)
print(answer.json())`;
    }
    case 'js':
      return `const response = await fetch("${plainUrl}", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.HF_TOKEN}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ "inputs": ${given}${rest} }),
});
console.log(await response.json());`;
    case 'curl':
      return `curl ${plainUrl} \\
  -H "Authorization: Bearer $HF_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"inputs": ${given}${rest}}'`;
  }
}

export function Code({
  model,
  url,
  provider
}: {
  model: Answerer;
  url?: string;
  provider?: string;
}): React.JSX.Element {
  const [language, setLanguage] = useState<Language>('python');
  const list = LANGUAGES.filter(({ id }) => model.chat || id !== 'openai');
  return (
    <div>
      <Pills options={list} value={language} onChange={setLanguage} small />
      <CodeBlock
        code={codeFor(model, language, url, provider)}
        language={LANGUAGES.find(({ id }) => id === language)?.code}
        copy
        className='mt-3 rounded-lg bg-gray-50! text-[13px] dark:bg-gray-950!'
      />
    </div>
  );
}

export const CodeModal = ({
  open,
  onClose,
  ...rest
}: { open: boolean; onClose: () => void } & Parameters<typeof Code>[0]): React.JSX.Element => (
  <Modal open={open} onClose={onClose} title='View Code' wide>
    <p className='mb-4 text-sm text-gray-500'>
      It works in Termux, on a rented machine and on a website of yours. HF_TOKEN is an access token from your
      settings.
    </p>
    <Code {...rest} />
  </Modal>
);
