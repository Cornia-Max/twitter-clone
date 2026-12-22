export interface Template {
  id: string;
  name: string;
  description: string;
  framework: 'Next.js' | 'Vite' | 'Other';
  useCase: string;
  /** Variables the code reads, asked for before the first deployment. */
  env: { key: string; hint: string; placeholder: string; fallback?: string; secret?: boolean }[];
  /** Colours of the small preview on the card. */
  tint: [string, string];
  files: Record<string, string>;
}

export const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
