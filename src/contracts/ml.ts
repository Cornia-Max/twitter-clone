import type { Capability, CapabilityKey, Cents, Id, Ms } from './common';

export interface DatasetInfo {
  /** Hub id ('HuggingFaceFW/fineweb-edu') or a vfs path for uploads. */
  id: string;
  source: 'hub' | 'upload';
  tokens: number;
  bytes: number;
  rows: number;
  /** 0..1: cleanliness, dedup, signal. */
  quality: number;
  /** Which skills this data feeds, weights sum to ~1. */
  domains: Partial<Record<CapabilityKey, number>>;
  license?: string;
  /** Real rows, used for flavour, tiny real training and to shape how the model talks. */
  samples: string[];
}

export interface TrainSpec {
  name: string;
  kind: 'pretrain' | 'sft' | 'lora' | 'dpo' | 'grpo' | 'custom';
  /** Hub id or artifact id the run starts from. */
  baseModel?: string;
  arch: string;
  params: number;
  trainableParams: number;
  contextLength: number;
  datasets: { info: DatasetInfo; weight: number }[];
  tokensPerStep: number;
  totalSteps: number;
  learningRate: number;
  warmupSteps?: number;
  schedule?: 'linear' | 'cosine' | 'constant';
  precision: 'fp32' | 'fp16' | 'bf16' | 'int8' | 'nf4';
  gradientCheckpointing?: boolean;
  optimizer?: string;
  machineId: Id;
  volume: string;
  outputDir: string;
  saveSteps?: number;
  loggingSteps?: number;
  seed?: number;
  /** The player's actual script, kept for provenance and quality judgement. */
  code?: string;
}

export type JobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'canceled';

/** Long training runs in real time and survives closing the terminal, the tab and the browser. */
export interface TrainJob {
  id: Id;
  spec: TrainSpec;
  status: JobStatus;
  createdAt: Ms;
  startedAt?: Ms;
  finishedAt?: Ms;
  secondsPerStep: number;
  /** Steps finished before the current uninterrupted stretch (resume from checkpoint). */
  baseStep: number;
  failure?: {
    kind: 'oom' | 'nan' | 'machine_down' | 'disk_full' | 'interrupted' | 'error';
    message: string;
    at: Ms;
  };
  checkpoints: { step: number; at: Ms; path: string; loss: number }[];
  artifactId?: Id;
}

export interface ModelArtifact {
  id: Id;
  name: string;
  createdAt: Ms;
  jobId?: Id;
  arch: string;
  params: number;
  sizeBytes: number;
  contextLength: number;
  trainedTokens: number;
  baseModel?: string;
  capability: Capability;
  /** What it was fed; decides what it knows and how it sounds. */
  datasets: string[];
  samples: string[];
  finalLoss: number;
  volume: string;
  path: string;
  hubRepo?: string;
  /** Set when genuinely trained in-browser: a small real checkpoint that can really generate. */
  realWeights?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * A training loop the player drives step by step from their own Python code (job kind 'custom'). The script sets the
 * pace; this supplies what a big model would do at that point and keeps dashboards and artifacts in step.
 */
export interface LiveRun {
  jobId: Id;
  /** Training loss after this many tokens for this model, data and learning rate. Deterministic, noise included. */
  lossAt(tokens: number): number;
  /** Held-out loss at the same point; drifts away from `lossAt` when the model overfits. */
  valLossAt(tokens: number): number;
  report(progress: {
    step: number;
    tokens: number;
    loss: number;
    learningRate?: number;
    gradNorm?: number;
  }): void;
  /** The script saved weights to this directory or file. Creates or updates the artifact living there. */
  save(path: string, progress: { step: number; tokens: number }): ModelArtifact;
  end(outcome: 'completed' | 'failed' | 'canceled', message?: string): void;
}

/** What `wandb.init()` creates: any metrics the player's script logs. */
export interface TrackedRun {
  id: Id;
  project: string;
  name: string;
  group?: string;
  jobId?: Id;
  machineId?: Id;
  config: Record<string, string | number | boolean | null>;
  state: 'running' | 'finished' | 'crashed';
  startedAt: Ms;
  finishedAt?: Ms;
  history: { step: number; at: Ms; values: Record<string, number> }[];
  summary: Record<string, string | number>;
}

export interface MlService {
  /** Turns raw text into facts about a dataset: quality and which skills it feeds. Cached by content. */
  inspectData(input: {
    id: string;
    source: DatasetInfo['source'];
    samples: string[];
    tokens: number;
    bytes: number;
    rows: number;
    license?: string;
  }): Promise<DatasetInfo>;
  /** For hand-written loops. Libraries like transformers.Trainer use `submit`, which keeps going with the tab closed. */
  openRun(spec: Omit<TrainSpec, 'totalSteps' | 'datasets'> & { dataset: DatasetInfo }): LiveRun;
  runs(): TrackedRun[];
  startRun(
    input: Pick<TrackedRun, 'project' | 'name' | 'config' | 'group' | 'jobId' | 'machineId'>
  ): TrackedRun;
  logRun(id: Id, step: number, values: Record<string, number>): void;
  finishRun(id: Id, state: 'finished' | 'crashed'): void;
  submit(spec: TrainSpec): { ok: true; job: TrainJob } | { ok: false; error: string };
  jobs(): TrainJob[];
  job(id: Id): TrainJob | undefined;
  cancel(id: Id): void;
  /** Closed-form progress at any instant; the source of truth for every progress bar and log line. */
  progress(
    id: Id,
    at?: Ms
  ): {
    step: number;
    fraction: number;
    loss: number;
    etaMs: number;
    tokensPerSecond: number;
    samplesPerSecond: number;
  };
  lossAt(id: Id, step: number): number;
  artifacts(): ModelArtifact[];
  artifact(id: Id): ModelArtifact | undefined;
  /** Look up a model dir the way from_pretrained would: artifact path, artifact id or hub repo id. */
  resolveModel(ref: string, volume?: string): Promise<ModelArtifact | undefined>;
  evaluate(
    artifactId: Id,
    benchmark: string
  ): Promise<{ benchmark: string; score: number; stderr: number; samples: number }>;
  /** Talk to a player's model. Its competence is bounded by its capability vector and flavoured by its data. */
  generate(
    artifactId: Id,
    messages: ChatMessage[],
    opts?: { maxTokens?: number; onDelta?: (t: string) => void; signal?: AbortSignal }
  ): Promise<{ text: string; promptTokens: number; completionTokens: number }>;
}

export interface Endpoint {
  id: Id;
  name: string;
  /** Public model id, e.g. 'acme/nova-7b'. */
  modelId: string;
  artifactId: Id;
  machineIds: Id[];
  /** Host serving it on the simulated internet, e.g. 'api.acme.ai'. Path is OpenAI-compatible /v1. */
  host: string;
  engine: string;
  status: 'deploying' | 'live' | 'degraded' | 'down' | 'stopped';
  createdAt: Ms;
  apiKeys: { id: Id; key: string; label: string; createdAt: Ms; lastUsedAt?: Ms; revoked?: boolean }[];
  pricing: { inputPerMCents: Cents; outputPerMCents: Cents };
  /** Listed for the public to discover (marketplace) or private. */
  listed: boolean;
  /** Free-form limits shown to customers. */
  rpm: number;
}

/** One bucket of simulated customer traffic. */
export interface UsageBucket {
  at: Ms;
  requests: number;
  errors: number;
  tokensIn: number;
  tokensOut: number;
  revenueCents: Cents;
  customers: number;
  p50Ms: number;
  p95Ms: number;
}

export interface InferenceService {
  endpoints(): Endpoint[];
  endpoint(id: Id): Endpoint | undefined;
  deploy(input: {
    name: string;
    modelId: string;
    artifactId: Id;
    machineIds: Id[];
    host: string;
    engine: string;
  }): { ok: true; endpoint: Endpoint } | { ok: false; error: string };
  update(id: Id, patch: Partial<Pick<Endpoint, 'pricing' | 'listed' | 'rpm' | 'name' | 'machineIds'>>): void;
  remove(id: Id): void;
  createKey(endpointId: Id, label: string): string;
  revokeKey(endpointId: Id, keyId: Id): void;
  usage(endpointId: Id, range: { from: Ms; to: Ms; buckets: number }): UsageBucket[];
}
