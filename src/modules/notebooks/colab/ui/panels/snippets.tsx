import { useState } from 'react';
import cn from 'clsx';
import { CodeBlock } from '@/ui/code-block';
import { useNotebook } from '../context';
import { Icon } from '../icons';
import { FIELD, FOCUS, Note, PanelTitle, Pill } from '../parts';

const SNIPPETS: { title: string; about: string; code: string }[] = [
  {
    title: 'Mounting Google Drive in your VM',
    about: 'Files of your Drive appear under /content/drive/MyDrive.',
    code: "from google.colab import drive\ndrive.mount('/content/drive')"
  },
  {
    title: 'Open files from your local file system',
    about: 'Asks for files and saves them next to the notebook.',
    code: "from google.colab import files\n\nuploaded = files.upload()\nfor name, data in uploaded.items():\n    print(f'{name}: {len(data):,} bytes')"
  },
  {
    title: 'Downloading files to your local file system',
    about: 'Writes a file and saves it to your device.',
    code: "from google.colab import files\n\nwith open('example.txt', 'w') as f:\n    f.write('some content')\n\nfiles.download('example.txt')"
  },
  {
    title: 'Read a secret',
    about: 'Keys belong into Secrets, not into cells.',
    code: "from google.colab import userdata\n\ntoken = userdata.get('HF_TOKEN')"
  },
  {
    title: 'Which GPU do I have?',
    about: 'What nvidia-smi and PyTorch see.',
    code: '!nvidia-smi\n\nimport torch\nprint(torch.cuda.is_available() and torch.cuda.get_device_name(0))'
  },
  {
    title: 'Visualization: line plot in Matplotlib',
    about: 'Two lines with a legend.',
    code: "import matplotlib.pyplot as plt\nimport numpy as np\n\nx = np.linspace(0, 10, 200)\nplt.plot(x, np.sin(x), label='sin')\nplt.plot(x, np.cos(x), label='cos')\nplt.legend()\nplt.show()"
  },
  {
    title: 'Visualization: histogram in Matplotlib',
    about: 'How values are spread.',
    code: 'import matplotlib.pyplot as plt\nimport numpy as np\n\nvalues = np.random.default_rng(0).normal(size=2000)\nplt.hist(values, bins=40)\nplt.show()'
  },
  {
    title: 'Pandas: read a CSV file',
    about: 'A table from a file or an address.',
    code: "import pandas as pd\n\ndf = pd.read_csv('sample_data/anscombe.csv')\ndf.head()"
  },
  {
    title: 'Pandas: group and summarise',
    about: 'One row for each group.',
    code: "import pandas as pd\n\ndf = pd.read_csv('sample_data/anscombe.csv')\ndf.groupby('Series').Y.agg(['mean', 'std', 'min', 'max']).round(2)"
  },
  {
    title: 'PyTorch: training loop',
    about: 'Fits a line to noisy points.',
    code: 'import torch\n\nx = torch.linspace(-1, 1, 200).unsqueeze(1)\ny = 3 * x + 0.5 + 0.1 * torch.randn_like(x)\nmodel = torch.nn.Linear(1, 1)\noptimizer = torch.optim.Adam(model.parameters(), lr=0.05)\n\nfor step in range(200):\n    loss = torch.nn.functional.mse_loss(model(x), y)\n    optimizer.zero_grad()\n    loss.backward()\n    optimizer.step()\nprint(loss.item(), model.weight.item(), model.bias.item())'
  },
  {
    title: 'Progress bar',
    about: 'tqdm shows how far a loop is.',
    code: 'from tqdm.auto import tqdm\nimport time\n\nfor _ in tqdm(range(50)):\n    time.sleep(0.02)'
  },
  {
    title: 'Ask for input',
    about: 'The cell waits for an answer.',
    code: "name = input('Your name: ')\nprint(f'Hello, {name}!')"
  }
];

export function SnippetsPanel(): React.JSX.Element {
  const { view, theme } = useNotebook();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = SNIPPETS.filter(({ title, about, code }) =>
    words.every((word) => `${title} ${about} ${code}`.toLowerCase().includes(word))
  );
  return (
    <>
      <PanelTitle onClose={() => view.set({ left: null })}>Code snippets</PanelTitle>
      <div className='px-5 pb-3'>
        <input
          aria-label='Filter code snippets'
          placeholder='Filter code snippets'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={FIELD}
        />
      </div>
      <ul className='min-h-0 flex-1 overflow-y-auto px-3 pb-6'>
        {shown.map(({ title, about, code }) => (
          <li key={title} className='border-b border-(--c-soft)'>
            <button
              type='button'
              aria-expanded={open === title}
              onClick={() => setOpen(open === title ? null : title)}
              className={cn(
                'flex min-h-11 w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-(--c-hover)',
                FOCUS
              )}
            >
              <span className='min-w-0 flex-1'>{title}</span>
              <Icon name={open === title ? 'up' : 'right'} size={18} />
            </button>
            {open === title && (
              <div className='px-2 pb-3'>
                <Note className='mb-2'>{about}</Note>
                <CodeBlock code={code} language='python' theme={theme} className='text-xs' />
                <Pill
                  tone='text'
                  className='mt-1 h-8'
                  onClick={() => {
                    view.add('code', 'below', code);
                    view.snack('Snippet inserted');
                  }}
                >
                  <Icon name='add' size={18} /> Insert
                </Pill>
              </div>
            )}
          </li>
        ))}
      </ul>
      {shown.length === 0 && <Note className='px-5'>No snippet matches “{query}”.</Note>}
    </>
  );
}
