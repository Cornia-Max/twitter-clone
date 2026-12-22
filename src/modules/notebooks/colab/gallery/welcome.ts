import { makeNotebook } from './make';
import type { Example } from './make';

const file = (): ReturnType<typeof makeNotebook> =>
  makeNotebook('welcome', [
    [
      'text',
      `
# Welcome to Colab

Colab lets you write and run Python in your browser: nothing to set up, files next to your code, and a GPU when you need one.

A notebook is a list of **cells**. This one is a text cell. Double-click it to see how it is written.
`
    ],
    [
      'text',
      `
## Run your first cell

Click the play button on the left of the cell below, or select it and press **Shift+Enter**. The first run connects to a runtime, which takes a few seconds.
`
    ],
    [
      'code',
      `
seconds_in_a_day = 24 * 60 * 60
seconds_in_a_day
`
    ],
    ['text', 'Variables stay in memory, so a later cell can use what an earlier one made:'],
    [
      'code',
      `
seconds_in_a_week = 7 * seconds_in_a_day
seconds_in_a_week
`
    ],
    [
      'text',
      `
## Data and charts

Popular libraries are already installed. Install others with \`%pip install name\`. The folder icon on the left shows the files of this runtime; \`sample_data\` has a small table to play with.
`
    ],
    [
      'code',
      `
import pandas as pd

points = pd.read_json('sample_data/anscombe.json')
points.groupby('Series').agg(['mean', 'std']).round(2)
`
    ],
    [
      'code',
      `
import matplotlib.pyplot as plt

fig, axes = plt.subplots(1, 4, figsize=(12, 3), sharex=True, sharey=True)
for ax, (name, group) in zip(axes, points.groupby('Series')):
    ax.scatter(group.X, group.Y)
    ax.set_title(f'Set {name}')
plt.show()
`
    ],
    [
      'text',
      `
All four sets have the same mean and nearly the same spread, and look nothing alike. That is why you plot first.

## Use a GPU

Choose **Runtime > Change runtime type**, pick a GPU and run this again. Free GPUs have limits; [compute units](/signup) buy longer sessions and faster chips.
`
    ],
    ['code', '!nvidia-smi'],
    [
      'text',
      `
## Where to go next

Open one of the example notebooks. Every one is ordinary code you can read, change and run:

- [Train a tiny GPT from scratch](/notebooks/tiny-gpt.ipynb)
- [Fine-tune with LoRA](/notebooks/lora.ipynb)
- [Evaluate a model](/notebooks/evaluate.ipynb)
- [Push a model to the Hugging Face Hub](/notebooks/push-to-hub.ipynb)
- [Serve a model and call its API](/notebooks/serve.ipynb)

Your own notebooks are saved in Google Drive, in the folder \`Colab Notebooks\`. Start one with **File > New notebook in Drive**.
`
    ]
  ]);

export const welcome: Example = {
  id: 'welcome',
  title: 'Welcome To Colab',
  summary: 'What a notebook is and how to run one',
  file
};
