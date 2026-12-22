import { createSlice } from '@/kernel/slice';
import type { MarketFilter } from './market';

export interface VastTemplate {
  id: string;
  name: string;
  image: string;
  about: string;
  tags: string[];
  ports: string;
  env?: Record<string, string>;
  onStart?: string;
}

/** Vast.ai's own images on Docker Hub, with tags that exist there. */
export const RECOMMENDED: VastTemplate[] = [
  {
    id: 'vast-cuda',
    name: 'NVIDIA CUDA',
    image: 'vastai/base-image:cuda-12.8.1-auto',
    about: 'Ubuntu with the CUDA development tools, SSH and Jupyter.',
    tags: ['Cuda 12.8', 'SSH', 'Jupyter'],
    ports: '8888/http,22/tcp'
  },
  {
    id: 'vast-pytorch',
    name: 'PyTorch (Vast)',
    image: 'vastai/pytorch:cuda-12.8.1-auto',
    about: 'PyTorch on CUDA 12.8 with SSH and Jupyter.',
    tags: ['Cuda 12.8', 'SSH', 'Jupyter'],
    ports: '8888/http,22/tcp'
  },
  {
    id: 'vast-pytorch-126',
    name: 'PyTorch, CUDA 12.6 (Vast)',
    image: 'vastai/pytorch:cuda-12.6.3-auto',
    about: 'For hosts with an older driver.',
    tags: ['Cuda 12.6', 'SSH', 'Jupyter'],
    ports: '8888/http,22/tcp'
  },
  {
    id: 'vast-unsloth',
    name: 'Unsloth Studio',
    image: 'vastai/unsloth-studio:2026.12.14-cuda-12.9-py312',
    about: 'Unsloth with its notebooks installed.',
    tags: ['Cuda 12.9', 'SSH', 'Jupyter'],
    ports: '8888/http,22/tcp'
  },
  {
    id: 'vast-desktop',
    name: 'Linux Desktop Container',
    image: 'vastai/linux-desktop:cuda-12.9-ubuntu24.04-2026-12-18',
    about: 'A desktop in the browser.',
    tags: ['Cuda 12.9', 'SSH'],
    ports: '6100/http,22/tcp'
  },
  {
    id: 'vast-comfy',
    name: 'ComfyUI',
    image: 'vastai/comfy:v0.49.0-cuda-12.9-py312',
    about: 'ComfyUI on port 8188.',
    tags: ['Cuda 12.9', 'SSH', 'Jupyter'],
    ports: '8188/http,8888/http,22/tcp'
  }
];

export const vastState = createSlice('compute_vast', () => ({
  templateId: null as string | null,
  mine: [] as VastTemplate[],
  diskGb: 16,
  /** What the search was set to; choosing a template on the way must not lose it. */
  filter: {} as Partial<MarketFilter>
}));

export const templateById = (id: string | null, mine: VastTemplate[]): VastTemplate | undefined =>
  [...mine, ...RECOMMENDED].find((t) => t.id === id);
