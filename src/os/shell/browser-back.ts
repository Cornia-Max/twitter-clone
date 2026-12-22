import Router from 'next/router';
import { systemBack } from '../api';

const TRAP = 'mirrorworld:back';

/**
 * The browser's Back button (and the back gesture of a real phone) acts as Android's Back. One extra history entry is
 * always kept in front of the page; going back lands on the page itself, which is still open, and the entry is renewed.
 */
export function startBrowserBack(): () => void {
  const arm = (): void => {
    if (history.state?.[TRAP]) return;
    history.pushState({ [TRAP]: true }, '');
  };
  const back = (): void => {
    if (history.state?.[TRAP]) return;
    arm();
    systemBack();
  };
  Router.beforePopState(() => false);
  arm();
  addEventListener('popstate', back);
  return () => {
    removeEventListener('popstate', back);
    Router.beforePopState(() => true);
  };
}
