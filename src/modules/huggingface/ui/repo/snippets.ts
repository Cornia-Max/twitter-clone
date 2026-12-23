import type { RepoView } from './view';
import type { IconName } from '../../data/icons';

export interface Snippet {
  id: string;
  label: string;
  icon: IconName;
  group: 'Libraries' | 'Notebooks' | 'Local Apps' | 'Download';
  /** Leads there instead of showing code. */
  to?: string;
  blocks: { title?: string; code: string; language: string }[];
}

const AUTO: Record<string, string> = {
  'text-generation': 'AutoModelForCausalLM',
  'image-text-to-text': 'AutoModelForImageTextToText',
  'text-classification': 'AutoModelForSequenceClassification',
  'token-classification': 'AutoModelForTokenClassification',
  'fill-mask': 'AutoModelForMaskedLM',
  'question-answering': 'AutoModelForQuestionAnswering',
  translation: 'AutoModelForSeq2SeqLM',
  summarization: 'AutoModelForSeq2SeqLM',
  'automatic-speech-recognition': 'AutoModelForSpeechSeq2Seq',
  'image-classification': 'AutoModelForImageClassification',
  'object-detection': 'AutoModelForObjectDetection'
};

/** How to load a repo, from what its files and card say. */
export function snippetsOf(repo: RepoView, files: string[]): Snippet[] {
  const { id, task, library } = repo;
  if (repo.type === 'dataset') {
    const first = files.find((path) => /\.(parquet|csv|jsonl?)$/.test(path));
    const reader = first?.endsWith('.parquet')
      ? 'read_parquet'
      : first?.endsWith('.csv')
        ? 'read_csv'
        : 'read_json';
    return [
      {
        id: 'datasets',
        label: 'Datasets',
        icon: 'transformers',
        group: 'Libraries',
        blocks: [
          { language: 'python', code: `from datasets import load_dataset\n\nds = load_dataset("${id}")` }
        ]
      },
      ...(first
        ? [
            {
              id: 'pandas',
              label: 'pandas',
              icon: 'viewer' as const,
              group: 'Libraries' as const,
              blocks: [
                {
                  language: 'python',
                  code: `import pandas as pd\n\ndf = pd.${reader}("hf://datasets/${id}/${first}"${/\.jsonl$/.test(first) ? ', lines=True' : ''})`
                }
              ]
            }
          ]
        : []),
      download(repo)
    ];
  }
  if (repo.type === 'space') return [download(repo)];
  const has = (file: RegExp): boolean => files.some((path) => file.test(path));
  const gguf = files.filter((path) => path.endsWith('.gguf'));
  const chat = !!repo.chatTemplate || repo.tags.includes('conversational');
  const out: Snippet[] = [];
  if (has(/^adapter_config\.json$/) && repo.meta.baseModels[0])
    out.push({
      id: 'peft',
      label: 'PEFT',
      icon: 'adapter',
      group: 'Libraries',
      blocks: [
        {
          language: 'python',
          code: `from peft import PeftModel\nfrom transformers import AutoModelForCausalLM\n\nbase_model = AutoModelForCausalLM.from_pretrained("${repo.meta.baseModels[0]}")\nmodel = PeftModel.from_pretrained(base_model, "${id}")`
        }
      ]
    });
  else if (library === 'transformers' || (!library && !repo.record && has(/^config\.json$/))) {
    const auto = AUTO[task ?? ''] ?? 'AutoModel';
    const speaks = task === 'text-generation' && chat;
    // The real Hub writes this too where the code of the model comes with the repository.
    const trust =
      repo.tags.includes('custom_code') || has(/^modeling_\w+\.py$/) ? ', trust_remote_code=True' : '';
    out.push({
      id: 'transformers',
      label: 'Transformers',
      icon: 'transformers',
      group: 'Libraries',
      blocks: [
        ...(task
          ? [
              {
                language: 'python',
                code: `# Use a pipeline as a high-level helper\nfrom transformers import pipeline\n\npipe = pipeline("${task}", model="${id}"${trust})${speaks ? `\nmessages = [\n    {"role": "user", "content": "Who are you?"},\n]\npipe(messages)` : ''}`
              }
            ]
          : []),
        {
          language: 'python',
          code: `# Load model directly\nfrom transformers import AutoTokenizer, ${auto}\n\ntokenizer = AutoTokenizer.from_pretrained("${id}"${trust})\nmodel = ${auto}.from_pretrained("${id}"${trust}, device_map="auto")${speaks ? `\nmessages = [\n    {"role": "user", "content": "Who are you?"},\n]\ninputs = tokenizer.apply_chat_template(\n    messages,\n    add_generation_prompt=True,\n    tokenize=True,\n    return_dict=True,\n    return_tensors="pt",\n).to(model.device)\n\noutputs = model.generate(**inputs, max_new_tokens=40)\nprint(tokenizer.decode(outputs[0][inputs["input_ids"].shape[-1]:]))` : ''}`
        }
      ]
    });
  } else if (library === 'diffusers')
    out.push({
      id: 'diffusers',
      label: 'Diffusers',
      icon: 'transformers',
      group: 'Libraries',
      blocks: [
        {
          language: 'python',
          code: `import torch\nfrom diffusers import DiffusionPipeline\n\npipe = DiffusionPipeline.from_pretrained("${id}", dtype=torch.bfloat16, device_map="cuda")\n\nprompt = "Astronaut in a jungle, cold color palette, muted colors, detailed, 8k"\nimage = pipe(prompt).images[0]`
        }
      ]
    });
  else if (library === 'sentence-transformers')
    out.push({
      id: 'sentence-transformers',
      label: 'sentence-transformers',
      icon: 'transformers',
      group: 'Libraries',
      blocks: [
        {
          language: 'python',
          code: `from sentence_transformers import SentenceTransformer\n\nmodel = SentenceTransformer("${id}")\n\nembeddings = model.encode(["That is a happy person", "That is a happy dog"])\nprint(model.similarity(embeddings, embeddings))`
        }
      ]
    });
  else if (library === 'mlx')
    out.push({
      id: 'mlx',
      label: 'MLX',
      icon: 'params',
      group: 'Libraries',
      blocks: [
        {
          language: 'python',
          code: `# pip install --upgrade mlx-lm\nfrom mlx_lm import load, generate\n\nmodel, tokenizer = load("${id}")\nprint(generate(model, tokenizer, prompt="Once upon a time in", verbose=True))`
        }
      ]
    });
  if (out.some(({ id: one }) => one === 'transformers' || one === 'peft'))
    out.push({
      id: 'colab',
      label: 'Google Colab',
      icon: 'colab',
      group: 'Notebooks',
      to: `https://colab.research.google.com/#fileId=${encodeURIComponent(`https://huggingface.co/${id}.ipynb`)}`,
      blocks: []
    });
  const generates = task === 'text-generation' || task === 'image-text-to-text';
  if (gguf.length) {
    const quant = gguf[0].match(/(?:^|[-_.])(I?Q\d\w*|BF16|F16)\.gguf$/i)?.[1];
    const name = `${id}${quant ? `:${quant}` : ''}`;
    out.push(
      {
        id: 'llama.cpp',
        label: 'llama.cpp',
        icon: 'llama-cpp',
        group: 'Local Apps',
        blocks: [
          {
            title: 'Install from brew and start a server',
            language: 'bash',
            code: `brew install llama.cpp\nllama-server -hf ${name}`
          },
          { title: 'Or run it in the terminal', language: 'bash', code: `llama-cli -hf ${name}` }
        ]
      },
      {
        id: 'ollama',
        label: 'Ollama',
        icon: 'quantize',
        group: 'Local Apps',
        blocks: [{ language: 'bash', code: `ollama run hf.co/${name}` }]
      },
      {
        id: 'lmstudio',
        label: 'LM Studio',
        icon: 'lm-studio',
        group: 'Local Apps',
        blocks: [{ language: 'bash', code: `lms get ${id}` }]
      }
    );
  } else if (generates && has(/\.safetensors$/))
    out.push(
      {
        id: 'vllm',
        label: 'vLLM',
        icon: 'vllm',
        group: 'Local Apps',
        blocks: [
          {
            title: 'Install from pip and serve model',
            language: 'bash',
            code: `# Install vLLM from pip:\npip install vllm\n# Start the vLLM server:\nvllm serve "${id}"\n# Call the server using curl (OpenAI-compatible API):\ncurl -X POST "http://localhost:8000/v1/chat/completions" \\\n\t-H "Content-Type: application/json" \\\n\t--data '{\n\t\t"model": "${id}",\n\t\t"messages": [\n\t\t\t{ "role": "user", "content": "What is the capital of France?" }\n\t\t]\n\t}'`
          },
          { title: 'Use Docker', language: 'bash', code: `docker model run hf.co/${id}` }
        ]
      },
      {
        id: 'sglang',
        label: 'SGLang',
        icon: 'sglang',
        group: 'Local Apps',
        blocks: [
          {
            title: 'Install from pip and serve model',
            language: 'bash',
            code: `# Install SGLang from pip:\npip install sglang\n# Start the SGLang server:\npython3 -m sglang.launch_server \\\n    --model-path "${id}" \\\n    --host 0.0.0.0 \\\n    --port 30000`
          }
        ]
      }
    );
  return [...out, download(repo)];
}

const download = ({ id, type }: RepoView): Snippet => ({
  id: 'hf',
  label: 'hf CLI',
  icon: 'file-download',
  group: 'Download',
  blocks: [
    {
      title: 'Download the whole repository',
      language: 'bash',
      code: `hf download ${id}${type === 'model' ? '' : ` --repo-type ${type}`}`
    },
    {
      title: 'Clone with git',
      language: 'bash',
      code: `# Make sure git-xet is installed (https://hf.co/docs/hub/git-xet)\ngit xet install\ngit clone https://huggingface.co/${type === 'model' ? '' : `${type}s/`}${id}`
    }
  ]
});
