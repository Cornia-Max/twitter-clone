import { api } from './api';
import { blog } from './blog';
import { chat } from './chat';
import { docs } from './docs';
import { landing } from './landing';
import { saas } from './saas';
import type { Template } from './types';

export type { Template } from './types';

/** Small, complete projects that build and run as they are. */
export const TEMPLATES: Template[] = [api, chat, saas, blog, docs, landing];

export const templateById = (id: string | null): Template | undefined => TEMPLATES.find((t) => t.id === id);
