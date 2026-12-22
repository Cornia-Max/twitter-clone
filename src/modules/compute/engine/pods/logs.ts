import { hash } from '@/kernel/rng';
import { history } from '../state';
import { simNow } from '../sim';
import type { Machine, MachineLogLine } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

const KEEP = 600;

export function writeLog(id: Id, stream: MachineLogLine['stream'], lines: string[], at: Ms = simNow()): void {
  history.set((s) => {
    const log = (s.logs[id] ??= []);
    lines.forEach((text, i) => log.push({ at: at + i, stream, text }));
    if (log.length > KEEP * 1.5) s.logs[id] = log.slice(-KEEP);
  });
}

const digest = (text: string): string =>
  Array.from({ length: 8 }, (_, i) => hash(`${text}:${i}`).toString(16).padStart(8, '0')).join('');
const repository = (image: string): [name: string, tag: string] => {
  const colon = image.lastIndexOf(':');
  return colon > image.lastIndexOf('/') ? [image.slice(0, colon), image.slice(colon + 1)] : [image, 'latest'];
};

/** What Runpod prints in the system tab while a pod is created. */
export const pullLines = (image: string, cached: boolean): string[] => {
  const [name, tag] = repository(image);
  return [
    `create container ${image}`,
    `${tag} Pulling from ${name}`,
    ...(cached ? [`Digest: sha256:${digest(image)}`, `Status: Image is up to date for ${image}`] : [])
  ];
};
export const pulledLines = (image: string): string[] => [
  `Digest: sha256:${digest(image)}`,
  `Status: Downloaded newer image for ${image}`
];
export const missingLines = (image: string): string[] => {
  const [name, tag] = repository(image);
  return [
    `error pulling image: Error response from daemon: manifest for ${name}:${tag} not found: manifest unknown: manifest unknown`
  ];
};
export const startLines = (image: string): string[] => [`start container for ${image}: begin`];

/** Output of the image's own start script. */
export function bootLines(machine: Machine): string[] {
  if (machine.vm)
    return [
      `${machine.vm.os} ${machine.name} ttyS0`,
      `cloud-init: ci-info: ${machine.ssh.host}`,
      `cloud-init: ci-info: authorized keys for user ${machine.ssh.user}: ${machine.authorizedKeys?.length ?? 0}`,
      'cloud-init: finished',
      `${machine.name} login:`
    ];
  if (/^runpod\/(pytorch|base)/.test(machine.image))
    return [
      'Starting Nginx service...',
      ' * Starting nginx nginx',
      '   ...done.',
      'Pod Started',
      ...(machine.env?.PUBLIC_KEY ? ['Setting up SSH...'] : []),
      ...(machine.env?.JUPYTER_PASSWORD || machine.ports?.some((p) => p.port === 8888)
        ? ['Starting Jupyter Lab...', 'Jupyter Lab started']
        : []),
      'Exporting environment variables...',
      'Start script(s) finished, Pod is ready to use.'
    ];
  if (/^runpod\/comfyui/.test(machine.image))
    return [
      'Starting FileBrowser on port 8080...',
      'Starting Jupyter Lab on port 8888...',
      'Starting ComfyUI...',
      'To see the GUI go to: http://0.0.0.0:8188'
    ];
  return [];
}
