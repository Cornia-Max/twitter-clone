import { createContext, useContext } from 'react';
import { useStore } from './use-store';
import type { NotebookDocument, NotebookState } from '../engine/document';
import type { Kernel, KernelState } from '../engine/kernel';
import type { Command, CommandId } from './commands';
import type { NotebookView, ViewState } from './view';

export interface NotebookContextValue {
  doc: NotebookDocument;
  kernel: Kernel;
  view: NotebookView;
  theme: 'light' | 'dark';
  navigate: (to: string, options?: { replace?: boolean }) => void;
  commands: () => Record<CommandId, Command>;
}
export const NotebookContext = createContext<NotebookContextValue | null>(null);

export function useNotebook(): NotebookContextValue {
  const value = useContext(NotebookContext);
  if (!value) throw new Error('Outside of a notebook');
  return value;
}
export const useDoc = <U,>(select: (state: NotebookState) => U): U => useStore(useNotebook().doc, select);
export const useKernel = <U,>(select: (state: KernelState) => U): U => useStore(useNotebook().kernel, select);
export const useView = <U,>(select: (state: ViewState) => U): U => useStore(useNotebook().view, select);
