import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { answerApi } from './api';
import { resumeAll, settle } from './life';
import { answerRouter } from './router';
import { answerEndpoint } from './serve';
import { forgive } from './wallet';
import type { Unsubscribe } from '@/contracts/common';

/** The addresses other programs of this world call: endpoints, their API, and the router in front of all models. */
export function startEndpoints(): Unsubscribe[] {
  const stops: Unsubscribe[] = [];
  const serve = (): void => {
    const net = tryService('net');
    if (!net || stops.length) return;
    stops.push(
      net.handle('*.endpoints.huggingface.cloud', (request) => answerEndpoint(request)),
      net.handle('api.endpoints.huggingface.cloud', answerApi),
      net.handle('router.huggingface.co', answerRouter)
    );
  };
  const off = bus.on('world.booted', () => {
    serve();
    forgive();
    resumeAll();
  });
  serve();
  return [off, () => stops.forEach((stop) => stop())];
}

export { settle };
