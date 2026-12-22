import type { CloudTemplate } from '@/contracts/compute';

const official = (
  id: string,
  name: string,
  image: string,
  containerDiskGb: number,
  volumeGb: number,
  ports: string,
  readme: string,
  category: CloudTemplate['category'] = 'NVIDIA'
): CloudTemplate => ({ id, name, image, containerDiskGb, volumeGb, ports, readme, category, official: true });

/** RunPod's own templates with their real ids, images, disks and ports. */
export const OFFICIAL_TEMPLATES: CloudTemplate[] = [
  official(
    'runpod-torch-v280',
    'Runpod Pytorch 2.8.0',
    'runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404',
    30,
    0,
    '8888/http,22/tcp',
    'PyTorch 2.8.0, CUDA 12.8.1, Python 3.12 and JupyterLab on Ubuntu 24.04.'
  ),
  official(
    'runpod-torch-v240',
    'Runpod Pytorch 2.4.0',
    'runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
    20,
    20,
    '8888/http,22/tcp',
    'PyTorch 2.4.0, CUDA 12.4.1, Python 3.11 and JupyterLab on Ubuntu 22.04.'
  ),
  official(
    'runpod-torch-v220',
    'Runpod Pytorch 2.2.0',
    'runpod/pytorch:2.2.0-py3.10-cuda12.1.1-devel-ubuntu22.04',
    20,
    20,
    '8888/http,22/tcp',
    'PyTorch 2.2.0, CUDA 12.1.1, Python 3.10 and JupyterLab on Ubuntu 22.04.'
  ),
  official(
    'runpod-torch-v21',
    'Runpod Pytorch 2.1.0',
    'runpod/pytorch:2.1.0-py3.10-cuda11.8.0-devel-ubuntu22.04',
    20,
    20,
    '8888/http,22/tcp',
    'PyTorch 2.1.0, CUDA 11.8, Python 3.10 and JupyterLab on Ubuntu 22.04.'
  ),
  official(
    'cw3nka7d08',
    'ComfyUI - CUDA 12.8',
    'runpod/comfyui:1.3.3-comfyuiv0.30.0-cuda12.8',
    150,
    50,
    '8188/http,8080/http,8888/http,22/tcp',
    'ComfyUI on port 8188, a file browser on 8080 and JupyterLab on 8888.'
  ),
  official(
    '9yo900pjtt',
    'Runpod Pytorch 2.8.0 for clusters',
    'runpod/pytorch:1.0.7-cu1281-torch280-ubuntu2404-cluster',
    50,
    30,
    '8888/http,8889/http,22/tcp',
    'The PyTorch 2.8.0 image prepared for multi-node training.'
  ),
  official(
    'runpod-torch-v240-rocm61',
    'Runpod Pytorch 2.4.0 ROCm 6.1',
    'runpod/pytorch:2.4.0-py3.10-rocm6.1.0-ubuntu22.04',
    40,
    40,
    '8888/http,22/tcp',
    'PyTorch 2.4.0 for AMD accelerators with ROCm 6.1.',
    'AMD'
  ),
  official(
    'runpod-ubuntu-2404',
    'Runpod Ubuntu 24.04',
    'runpod/base:1.0.2-ubuntu2404',
    10,
    0,
    '8888/http,22/tcp',
    'A plain Ubuntu 24.04 with SSH and common tools.',
    'CPU'
  ),
  official(
    'runpod-ubuntu-2204',
    'Runpod Ubuntu 22.04',
    'runpod/base:1.0.2-ubuntu2204',
    10,
    0,
    '8888/http,22/tcp',
    'A plain Ubuntu 22.04 with SSH and common tools.',
    'CPU'
  ),
  official(
    'vllm',
    'vLLM Latest',
    'vllm/vllm-openai:latest',
    50,
    100,
    '8000/http,22/tcp',
    'OpenAI compatible server. Set the model as the start command, for example: --model Qwen/Qwen3-8B --host 0.0.0.0 --port 8000'
  ),
  official(
    'hf23frbcgj',
    'Network storage file browser',
    'filebrowser/filebrowser:v2.63.5',
    5,
    0,
    '80/http',
    'Browse and manage the files of a network volume.'
  )
];

/** Compressed size on the registry in GB (Docker Hub, December 2026), by repository and tag prefix. */
const IMAGE_SIZES: [RegExp, number][] = [
  [/^runpod\/pytorch:2\.\d/, 7.4],
  [/^runpod\/pytorch/, 9.8],
  [/^runpod\/comfyui/, 11.2],
  [/^runpod\/base/, 1.1],
  [/^runpod\/worker-v1-vllm/, 10.3],
  [/^vllm\/vllm-openai/, 9.7],
  [/^runpod\/stable-diffusion/, 15.6],
  [/^filebrowser\//, 0.02],
  [/^(library\/)?(ubuntu|debian)(:|$)/, 0.03],
  [/^(library\/)?python(:|$)/, 0.35],
  [/^pytorch\/pytorch/, 4.1],
  [/^nvidia\/cuda/, 3.2],
  [/^huggingface\/transformers/, 8.6],
  [/^ollama\/ollama/, 1.9]
];
export const knownImageGb = (image: string): number | undefined =>
  IMAGE_SIZES.find(([pattern]) => pattern.test(image))?.[1];

/** Images the hosts keep warm: only the start of the container has to be waited for. */
export const isCached = (image: string): boolean =>
  /^(runpod\/(pytorch|base)|vastai\/(base-image|pytorch))/.test(image);

/** 'user/image:tag', 'image', 'ghcr.io/user/image@sha256:…' */
export const isImageRef = (image: string): boolean =>
  /^([a-z0-9.-]+(:\d+)?\/)?[a-z0-9]+(?:[._/-]+[a-z0-9]+)*(:[\w][\w.-]{0,127})?(@sha256:[a-f0-9]{64})?$/.test(
    image
  );
