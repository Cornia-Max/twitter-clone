import type { ModuleDef } from '@/contracts/module';

/** Fetches every module. They are far bigger than the phone itself, which is on the screen before they arrive. */
export async function loadModules(): Promise<ModuleDef[]> {
  const { unpack } = await import('./all');
  return unpack();
}
