import { makeNotebook } from './make';
import type { Example } from './make';

const file = (): ReturnType<typeof makeNotebook> =>
  makeNotebook('eval', [
    [
      'text',
      `
# Evaluate a model

A lower training loss is not yet a better model. This notebook compares two models the way it should be done: on data neither has seen, against a simple baseline, and with an error bar that says whether the difference is real.
`
    ],
    [
      'code',
      `
import numpy as np
import pandas as pd
from sklearn.datasets import load_digits
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split

rng = np.random.default_rng(0)
digits = load_digits()
print(f'{len(digits.data)} handwritten digits, {digits.data.shape[1]} pixels each')
`
    ],
    [
      'text',
      `
## 1. Split first

Three parts. Train on the first, choose settings on the second, look at the third once.
`
    ],
    [
      'code',
      `
x_rest, x_test, y_rest, y_test = train_test_split(digits.data / 16, digits.target, test_size=0.25, random_state=0, stratify=digits.target)
x_train, x_val, y_train, y_val = train_test_split(x_rest, y_rest, test_size=0.25, random_state=0, stratify=y_rest)

# The same picture in two parts would make the score too good.
seen = {row.tobytes() for row in x_train}
print('pictures of the test set that are in the training set:', sum(row.tobytes() in seen for row in x_test))
print(len(x_train), 'train', len(x_val), 'validation', len(x_test), 'test')
`
    ],
    ['text', '## 2. Baseline and two candidates'],
    [
      'code',
      `
def best(make, settings):
    models = [(make(value).fit(x_train, y_train), value) for value in settings]
    scores = [model.score(x_val, y_val) for model, _ in models]
    model, value = models[int(np.argmax(scores))]
    print(f'{type(model).__name__:24s} best setting {value}: {max(scores):.1%} on validation')
    return model

linear = best(lambda c: LogisticRegression(C=c, max_iter=400), [0.01, 0.1, 1.0])
forest = best(lambda n: RandomForestClassifier(n_estimators=n, random_state=0), [10, 40, 80])

common = np.bincount(y_train).argmax()
answers = {
    f'always "{common}"': np.full(len(y_test), common),
    'logistic regression': linear.predict(x_test),
    'random forest': forest.predict(x_test),
}
`
    ],
    [
      'text',
      `
## 3. Score with an error bar

450 test pictures are a sample. Drawing new samples from them many times (the bootstrap) shows how much the score would move with other pictures.
`
    ],
    [
      'code',
      `
draws = rng.integers(0, len(y_test), size=(2000, len(y_test)))

def interval(values):
    means = values[draws].mean(axis=1)
    return values.mean(), *np.percentile(means, [2.5, 97.5])

rows = [[name, *interval((guess == y_test).astype(float))] for name, guess in answers.items()]
table = pd.DataFrame(rows, columns=['model', 'accuracy', 'low', 'high'])
table.style.format({c: '{:.1%}' for c in ['accuracy', 'low', 'high']}).hide(axis='index')
`
    ],
    [
      'text',
      `
## 4. Is one really better?

Overlapping bars do not settle it. Both models answered the same pictures, so compare them picture by picture.
`
    ],
    [
      'code',
      `
a = (answers['random forest'] == y_test).astype(float)
b = (answers['logistic regression'] == y_test).astype(float)
mean, low, high = interval(a - b)
print(f'forest minus linear: {mean:+.1%}, 95% interval {low:+.1%} to {high:+.1%}')
print('The difference is larger than chance.' if low > 0 or high < 0 else 'This test set cannot tell them apart.')
`
    ],
    ['text', '## 5. Look at the mistakes\n\nOne number hides where a model fails.'],
    [
      'code',
      `
import matplotlib.pyplot as plt

guess = answers['random forest']
wrong = np.flatnonzero(guess != y_test)[:8]
if len(wrong):
    fig, axes = plt.subplots(1, len(wrong), figsize=(1.3 * len(wrong), 1.7))
    for ax, i in zip(np.atleast_1d(axes), wrong):
        ax.imshow(x_test[i].reshape(8, 8), cmap='gray_r')
        ax.set_title(f'{y_test[i]} read as {guess[i]}', fontsize=8)
        ax.axis('off')
    plt.show()

pd.crosstab(y_test, guess, rownames=['is'], colnames=['read as'])
`
    ],
    [
      'text',
      `
## For language models

The same four rules hold: hold out data the model has not seen, check for leaks, compare with a baseline, and give an interval. Text needs one more: write the scoring rule down before you look at the answers, because it is easy to like the ones you hoped for.
`
    ]
  ]);

export const evaluate: Example = {
  id: 'evaluate',
  title: 'Evaluate a model.ipynb',
  summary: 'Held-out data, baselines, error bars and a look at the mistakes',
  file
};
