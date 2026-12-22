import { createContext, useContext } from 'react';
import type { Id } from '@/contracts/common';
import type { IconName } from './icons';

export interface XToast {
  text: string;
  action?: { label: string; run: () => void };
}
/** What people without an account are asked when they try to take part. */
export interface JoinPrompt {
  icon: IconName;
  tone?: 'like' | 'repost' | 'accent';
  title: string;
  text: string;
}
export interface ConfirmPrompt {
  title: string;
  text: string;
  confirm: string;
  danger?: boolean;
  /** False when there is nothing to decide, only to read. */
  cancel?: false;
  run?: () => void;
}
export interface ReportTarget {
  postId?: Id;
  accountId: Id;
}

/** Things that happen over the current screen, one of each per X window. */
export interface XActions {
  toast: (toast: XToast | string) => void;
  confirm: (prompt: ConfirmPrompt) => void;
  report: (target: ReportTarget) => void;
  /** Runs something X may refuse. Refusals become a toast; without an account the visitor is asked to join. */
  attempt: (run: () => unknown, join?: JoinPrompt) => boolean;
}

export const ActionsContext = createContext<XActions | null>(null);
export function useActions(): XActions {
  const actions = useContext(ActionsContext);
  if (!actions) throw new Error('useActions outside of X');
  return actions;
}
