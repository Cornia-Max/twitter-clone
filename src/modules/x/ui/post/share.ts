import { copyText } from '@/ui/code-block';
import { useActions } from '../core/act';
import { to } from '../core/routes';
import type { Id } from '@/contracts/common';

export const postUrl = (handle: string, id: Id): string => `https://x.com${to.post(handle, id)}`;

export function useCopyLink(): (url: string) => void {
  const { toast } = useActions();
  return (url) => void copyText(url).then((done) => toast(done ? 'Copied to clipboard' : url));
}
