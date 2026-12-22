import type { IconName } from './icons';

/** What the Hub filters by, in its own order. */
export type TaskColour = 'orange' | 'blue' | 'red' | 'green' | 'indigo' | 'yellow' | 'purple';

export interface Task {
  id: string;
  name: string;
  group: string;
  colour: TaskColour;
  icon: IconName;
}

const task = (group: string, colour: TaskColour, rows: [string, string, IconName][]): Task[] =>
  rows.map(([id, name, icon]) => ({ id, name, group, colour, icon }));

export const TASKS: Task[] = [
  ...task('Multimodal', 'orange', [
    ['audio-text-to-text', 'Audio-Text-to-Text', 'task-audio-text-to-text'],
    ['image-text-to-text', 'Image-Text-to-Text', 'task-image-text-to-text'],
    ['image-text-to-image', 'Image-Text-to-Image', 'task-image-text-to-image'],
    ['image-text-to-video', 'Image-Text-to-Video', 'task-image-text-to-video'],
    ['visual-question-answering', 'Visual Question Answering', 'task-visual-question-answering'],
    ['document-question-answering', 'Document Question Answering', 'task-document-question-answering'],
    ['video-text-to-text', 'Video-Text-to-Text', 'task-video-text-to-text'],
    ['visual-document-retrieval', 'Visual Document Retrieval', 'task-visual-document-retrieval'],
    ['any-to-any', 'Any-to-Any', 'task-any-to-any']
  ]),
  ...task('Computer Vision', 'blue', [
    ['depth-estimation', 'Depth Estimation', 'task-depth-estimation'],
    ['image-classification', 'Image Classification', 'task-image-classification'],
    ['object-detection', 'Object Detection', 'task-object-detection'],
    ['image-segmentation', 'Image Segmentation', 'task-image-segmentation'],
    ['text-to-image', 'Text-to-Image', 'task-text-to-image'],
    ['image-to-text', 'Image-to-Text', 'task-image-text-to-text'],
    ['image-to-image', 'Image-to-Image', 'task-image-to-image'],
    ['image-to-video', 'Image-to-Video', 'task-image-to-video'],
    [
      'unconditional-image-generation',
      'Unconditional Image Generation',
      'task-unconditional-image-generation'
    ],
    ['video-classification', 'Video Classification', 'task-video-classification'],
    ['text-to-video', 'Text-to-Video', 'task-text-to-video'],
    ['zero-shot-image-classification', 'Zero-Shot Image Classification', 'task-visual-document-retrieval'],
    ['mask-generation', 'Mask Generation', 'task-mask-generation'],
    ['zero-shot-object-detection', 'Zero-Shot Object Detection', 'task-zero-shot-object-detection'],
    ['text-to-3d', 'Text-to-3D', 'task-text-to-3d'],
    ['image-to-3d', 'Image-to-3D', 'task-image-to-3d'],
    ['image-feature-extraction', 'Image Feature Extraction', 'task-image-feature-extraction'],
    ['keypoint-detection', 'Keypoint Detection', 'task-keypoint-detection'],
    ['video-to-video', 'Video-to-Video', 'task-video-to-video']
  ]),
  ...task('Natural Language Processing', 'red', [
    ['text-classification', 'Text Classification', 'task-text-classification'],
    ['token-classification', 'Token Classification', 'task-token-classification'],
    ['table-question-answering', 'Table Question Answering', 'task-table-question-answering'],
    ['question-answering', 'Question Answering', 'task-question-answering'],
    ['zero-shot-classification', 'Zero-Shot Classification', 'task-zero-shot-classification'],
    ['translation', 'Translation', 'task-translation'],
    ['summarization', 'Summarization', 'task-summarization'],
    ['feature-extraction', 'Feature Extraction', 'task-feature-extraction'],
    ['text-generation', 'Text Generation', 'task-text-generation'],
    ['fill-mask', 'Fill-Mask', 'task-visual-document-retrieval'],
    ['sentence-similarity', 'Sentence Similarity', 'task-sentence-similarity'],
    ['text-ranking', 'Text Ranking', 'task-question-answering']
  ]),
  ...task('Audio', 'green', [
    ['text-to-speech', 'Text-to-Speech', 'task-text-to-speech'],
    ['text-to-audio', 'Text-to-Audio', 'task-text-to-speech'],
    ['automatic-speech-recognition', 'Automatic Speech Recognition', 'task-automatic-speech-recognition'],
    ['audio-to-audio', 'Audio-to-Audio', 'task-audio-text-to-text'],
    ['audio-classification', 'Audio Classification', 'task-audio-classification'],
    ['voice-activity-detection', 'Voice Activity Detection', 'task-voice-activity-detection']
  ]),
  ...task('Tabular', 'indigo', [
    ['tabular-classification', 'Tabular Classification', 'task-tabular-classification'],
    ['tabular-regression', 'Tabular Regression', 'task-tabular-regression'],
    ['time-series-forecasting', 'Time Series Forecasting', 'task-time-series-forecasting']
  ]),
  ...task('Reinforcement Learning', 'yellow', [
    ['reinforcement-learning', 'Reinforcement Learning', 'task-reinforcement-learning'],
    ['robotics', 'Robotics', 'task-robotics']
  ]),
  ...task('Other', 'purple', [['graph-ml', 'Graph Machine Learning', 'task-graph-ml']])
];

export const taskOf = (id: string | undefined): Task | undefined => TASKS.find((task) => task.id === id);

export interface Facet {
  id: string;
  name: string;
  icon?: IconName;
}

const facets = (rows: string): Facet[] =>
  rows
    .trim()
    .split('\n')
    .map((row) => {
      const [id, name, icon] = row.trim().split('|');
      return { id, name, ...(icon && { icon: icon as IconName }) };
    });

export const LIBRARIES: Facet[] = facets(`
  pytorch|PyTorch|lib-pytorch
  tf|TensorFlow|lib-tensorflow
  jax|JAX|lib-jax
  safetensors|Safetensors|safetensors
  transformers|Transformers|transformers
  peft|PEFT
  gguf|GGUF|lib-gguf
  tensorboard|TensorBoard
  diffusers|Diffusers|lib-diffusers
  onnx|ONNX|lib-onnx
  mlx|MLX|lib-mlx
  stable-baselines3|stable-baselines3
  sentence-transformers|sentence-transformers|lib-sentence-transformers
  ml-agents|ml-agents
  keras|Keras|lib-keras
  joblib|Joblib
  tf-keras|TF-Keras|lib-tf-keras
  transformers.js|Transformers.js|lib-transformers.js
  openvino|OpenVINO|lib-openvino
  coreml|Core ML|lib-coreml
  timm|timm
  adapter-transformers|Adapters
  setfit|setfit
  tflite|LiteRT
  sample-factory|sample-factory
  nemo|NeMo|lib-nemo
  microduck|Microduck
  flair|Flair|lib-flair
  rust|Rust|lib-rust
  sklearn|Scikit-learn
  litert|LiteRT
  fastai|fastai|lib-fastai
  espnet|ESPnet|lib-espnet
  spacy|spaCy|lib-spacy
  executorch|ExecuTorch
  bertopic|BERTopic
  open_clip|OpenCLIP
  fasttext|fastText
  litert-lm|LiteRT-LM
  keras-hub|KerasHub|lib-keras
  speechbrain|speechbrain|lib-speechbrain
  asteroid|Asteroid|lib-asteroid
  PaddleOCR|PaddleOCR
  llamafile|llamafile|lib-llamafile
  allennlp|AllenNLP
  paddlepaddle|PaddlePaddle|lib-paddlepaddle
  fairseq|Fairseq
  coreai|Core AI
  stanza|Stanza|lib-stanza
  pyannote-audio|pyannote.audio
  optimum_habana|Habana
  span-marker|SpanMarker
  unity-sentis|unity-sentis
  optimum_graphcore|Graphcore
  paddlenlp|paddlenlp|lib-paddlepaddle
  dduf|DDUF|lib-dduf
  asimov|Asimov
  unitree-rl|Unitree|lib-unitree
  univa|univa
`);

export const LANGUAGES: Facet[] = facets(`
  en|English
  zh|Chinese
  es|Spanish
  fr|French
  de|German
  ja|Japanese
  ko|Korean
  pt|Portuguese
  it|Italian
  ru|Russian
  ar|Arabic
  hi|Hindi
  tr|Turkish
  vi|Vietnamese
  pl|Polish
  th|Thai
  multilingual|multilingual
  nl|Dutch
  id|Indonesian
  sv|Swedish
  uk|Ukrainian
  ro|Romanian
  fi|Finnish
  cs|Czech
  bn|Bengali
  fa|Persian
  el|Greek
  da|Danish
  he|Hebrew
  hu|Hungarian
  ta|Tamil
  ms|Malay
  te|Telugu
  bg|Bulgarian
  ur|Urdu
  ne|Nepali
  mr|Marathi
  sk|Slovak
  sl|Slovenian
  et|Estonian
  hr|Croatian
  sw|Swahili
  lt|Lithuanian
  ca|Catalan
  no|Norwegian
  gu|Gujarati
  sr|Serbian
  lv|Latvian
  ml|Malayalam
  kn|Kannada
  pa|Panjabi
  my|Burmese
  is|Icelandic
  kk|Kazakh
  km|Khmer
  tl|Tagalog
  gl|Galician
  eu|Basque
  af|Afrikaans
  am|Amharic
  ka|Georgian
  as|Assamese
  hy|Armenian
  ha|Hausa
  mn|Mongolian
  be|Belarusian
  cy|Welsh
  mk|Macedonian
  si|Sinhala
  yo|Yoruba
  mt|Maltese
  az|Azerbaijani
  lo|Lao
  uz|Uzbek
  bs|Bosnian
  sq|Albanian
  sd|Sindhi
  sa|Sanskrit
  fra|French
  ga|Irish
  so|Somali
  la|Latin
  jv|Javanese
  su|Sundanese
  ps|Pashto
  sn|Shona
  or|Oriya
  nn|Norwegian Nynorsk
  mg|Malagasy
  ht|Haitian
`);

export const LICENSES: Facet[] = facets(`
  apache-2.0|apache-2.0
  mit|mit
  other|other
  openrail|openrail
  creativeml-openrail-m|creativeml-openrail-m
  cc-by-nc-4.0|cc-by-nc-4.0
  cc-by-4.0|cc-by-4.0
  gemma|gemma
  openrail++|openrail++
  llama2|llama2
  llama3|llama3
  llama3.1|llama3.1
  llama3.2|llama3.2
  cc-by-nc-sa-4.0|cc-by-nc-sa-4.0
  bsd-3-clause|bsd-3-clause
  cc-by-sa-4.0|cc-by-sa-4.0
  afl-3.0|afl-3.0
  gpl-3.0|gpl-3.0
  agpl-3.0|agpl-3.0
  bigscience-bloom-rail-1.0|bigscience-bloom-rail-1.0
  bigscience-openrail-m|bigscience-openrail-m
  artistic-2.0|artistic-2.0
  llama3.3|llama3.3
  bigcode-openrail-m|bigcode-openrail-m
  cc|cc
  cc-by-nc-nd-4.0|cc-by-nc-nd-4.0
  cc0-1.0|cc0-1.0
  wtfpl|wtfpl
  unlicense|unlicense
  bsd-2-clause|bsd-2-clause
  bsl-1.0|bsl-1.0
  bsd|bsd
  llama4|llama4
  openmdw-1.1|openmdw-1.1
  cc-by-sa-3.0|cc-by-sa-3.0
  gpl|gpl
  c-uda|c-uda
  cc-by-2.0|cc-by-2.0
  bsd-3-clause-clear|bsd-3-clause-clear
  cc-by-nc-2.0|cc-by-nc-2.0
  cdla-permissive-2.0|cdla-permissive-2.0
  cc-by-nd-4.0|cc-by-nd-4.0
  gpl-2.0|gpl-2.0
  apple-amlr|apple-amlr
  cc-by-3.0|cc-by-3.0
  cc-by-nc-3.0|cc-by-nc-3.0
  lgpl-3.0|lgpl-3.0
  mpl-2.0|mpl-2.0
  cc-by-2.5|cc-by-2.5
  fair-noncommercial-research-license|fair-noncommercial-research-license
  cc-by-nc-sa-3.0|cc-by-nc-sa-3.0
  odc-by|odc-by
  osl-3.0|osl-3.0
  cc-by-nc-nd-3.0|cc-by-nc-nd-3.0
  pddl|pddl
  gfdl|gfdl
  ecl-2.0|ecl-2.0
  ms-pl|ms-pl
  cc-by-nc-sa-2.0|cc-by-nc-sa-2.0
  grok2-community|grok2-community
  apple-ascl|apple-ascl
  deepfloyd-if-license|deepfloyd-if-license
  etalab-2.0|etalab-2.0
  cdla-sharing-1.0|cdla-sharing-1.0
  epl-2.0|epl-2.0
  eupl-1.2|eupl-1.2
  cdla-permissive-1.0|cdla-permissive-1.0
  odbl|odbl
  lgpl|lgpl
  openmdw-1.0|openmdw-1.0
  eupl-1.1|eupl-1.1
  zlib|zlib
  lppl-1.3c|lppl-1.3c
  lgpl-2.1|lgpl-2.1
  epl-1.0|epl-1.0
  isc|isc
  ncsa|ncsa
  intel-research|intel-research
  h-research|h-research
  lgpl-lr|lgpl-lr
  postgresql|postgresql
  ofl-1.1|ofl-1.1
`);

export const APPS: Facet[] = facets(`
  llama.cpp|llama.cpp|llama-cpp
  llama-app|Llama|lib-llama-app
  lmstudio|LM Studio|lm-studio
  jan|Jan|lib-jan
  drawthings|Draw Things
  diffusionbee|DiffusionBee
  joyfusion|JoyFusion
  vllm|vLLM|vllm
  ollama|Ollama|lib-ollama
  mlx-lm|MLX LM|lib-mlx-lm
  docker-model-runner|Docker Model Runner|lib-docker
  lemonade|Lemonade
  sglang|SGLang|sglang
  unsloth|Unsloth Desktop
  pi|Pi
  hermes-agent|Hermes Agent
  atomic-chat|Atomic Chat
  openclaw|OpenClaw
`);

export const PROVIDERS: Facet[] = facets(`
  deepinfra|DeepInfra|provider-deepinfra
  baseten|Baseten|provider-baseten
  cerebras|Cerebras|provider-cerebras
  featherless-ai|Featherless AI|provider-featherless-ai
  fireworks-ai|Fireworks|provider-fireworks-ai
  fal-ai|fal|provider-fal-ai
  cohere|Cohere|provider-cohere
  coreweave|CoreWeave|provider-coreweave
  digitalocean|DigitalOcean|provider-digitalocean
  wavespeed|WaveSpeed
  parasail|Parasail|provider-parasail
  nebius|Nebius|provider-nebius
  primeintellect|Prime Intellect
  liquid|Liquid AI|provider-liquid
  mistral|Mistral|provider-mistral
  replicate|Replicate|provider-replicate
  reka|Reka
  amazon-bedrock|Amazon Bedrock
  cloudflare|Cloudflare|provider-cloudflare
  hf-inference|HF Inference API|provider-hf-inference
  perplexity|Perplexity|provider-perplexity
`);

export const MODEL_TREE: Facet[] = facets(`
  base|Base|models
  adapter|Adapters|adapter
  finetune|Finetunes|finetune
  quantized|Quantizations|quantization
  merge|Merges|merge
  drafter|Drafters|drafter
`);

export const MISC: Facet[] = facets(`
  moe|Mixture of Experts
  merge|Merge|merge
  4-bit|4-bit precision
  8-bit|8-bit precision
  custom_code|custom_code
  eval-results|Eval Results|eval
  endpoints_compatible|Inference Endpoints|endpoints
`);

export const MODALITIES: Facet[] = facets(`
  modality:3d|3D|modality-3d
  modality:audio|Audio|modality-audio
  modality:document|Document|modality-document
  modality:geospatial|Geospatial|modality-geospatial
  modality:image|Image|modality-image
  modality:tabular|Tabular|modality-tabular
  modality:text|Text|modality-text
  modality:timeseries|Time-series|modality-timeseries
  modality:video|Video|modality-video
`);

export const FORMATS: Facet[] = facets(`
  format:json|json|format-json
  format:csv|csv|format-csv
  format:parquet|parquet|format-parquet
  format:optimized-parquet|optimized-parquet|format-parquet
  format:imagefolder|imagefolder|format-imagefolder
  format:soundfolder|soundfolder|format-soundfolder
  format:webdataset|webdataset|format-webdataset
  format:text|text|format-fmt-text
  format:arrow|arrow|format-arrow-format
`);

export const DATASET_LIBRARIES: Facet[] = facets(`
  library:datasets|Datasets|transformers
  library:pandas|pandas
  library:polars|Polars
  library:dask|Dask|lib-dask
  library:mlcroissant|Croissant
  library:webdataset|WebDataset|format-webdataset
  library:argilla|Argilla
  library:distilabel|Distilabel
  library:fiftyone|FiftyOne
`);
