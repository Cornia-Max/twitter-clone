import { tryService } from '@/kernel/services';
import { bus } from '@/kernel/bus';
import { servePreviews } from './hook';
import { findPreview } from './project';
import { answerTurso } from './turso';
import { startTursoConnect } from './turso-connect';
import { startResend } from './resend';
import { settleInterrupted } from './work';
import type { Unsubscribe } from '@/contracts/common';

export function startV0(): Unsubscribe[] {
  const stops: Unsubscribe[] = [];
  const serve = (): void => {
    const net = tryService('net');
    if (net && stops.length < 1) stops.push(net.handle('*.turso.io', answerTurso));
  };
  serve();
  settleInterrupted();
  return [
    servePreviews(findPreview),
    ...startTursoConnect(),
    ...startResend(),
    bus.on('world.booted', serve),
    () => stops.forEach((stop) => stop())
  ];
}
