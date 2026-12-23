/** Libraries that code of a model may import and that do not come with torch and transformers: import name, name on PyPI. */
const MORE: Record<string, string> = {
  einops: 'einops',
  tiktoken: 'tiktoken',
  sentencepiece: 'sentencepiece',
  datasets: 'datasets',
  sklearn: 'scikit-learn',
  scipy: 'scipy',
  pandas: 'pandas',
  yaml: 'pyyaml',
  omegaconf: 'omegaconf'
};

export const packagesOf = (code: string[]): string[] => {
  const found = new Set<string>();
  for (const text of code)
    for (const [, name] of text.matchAll(/^[ \t]*(?:import|from)[ \t]+(\w+)/gm))
      if (MORE[name]) found.add(MORE[name]);
  return [...found];
};
