import { useState } from 'react';
import { randomPodName, useTemplates } from '../../../engine';
import { formatEnv } from '../catalogue';
import type { CloudTemplate } from '@/contracts/compute';
import type { PodBody } from '../pod-body';

const bodyOf = (template: CloudTemplate): PodBody => ({
  image: template.image,
  containerDiskGb: template.containerDiskGb,
  volumeGb: template.volumeGb,
  ports: template.ports,
  env: formatEnv(template.env),
  startCommand: template.startCommand ?? ''
});

export interface Draft {
  template: CloudTemplate;
  body: PodBody;
  name: string;
  ssh: boolean;
  jupyter: boolean;
  gpuCount: number;
  spot: boolean;
}

/** What the player has typed so far. Choosing another template starts its fields afresh and keeps the rest. */
export function useDraft(templateId?: string): {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  choose: (template: CloudTemplate) => void;
  templates: CloudTemplate[];
} {
  const templates = useTemplates();
  const [draft, setDraft] = useState<Draft>(() => {
    const template = templates.find((t) => t.id === templateId) ?? templates[0];
    return {
      template,
      body: bodyOf(template),
      name: randomPodName(),
      ssh: true,
      jupyter: true,
      gpuCount: 1,
      spot: false
    };
  });
  const set = (patch: Partial<Draft>): void => setDraft((d) => ({ ...d, ...patch }));
  return { draft, set, choose: (template) => set({ template, body: bodyOf(template) }), templates };
}
