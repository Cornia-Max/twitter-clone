import type { SymbolKind } from '../engine/symbols';
import type { CodiconName } from './icon';

/** Icon and colour of each kind, as in the outline of the real editor. */
export const SYMBOL: Record<SymbolKind, [CodiconName, string]> = {
  class: ['symbol-class', 'text-[#ee9d28]'],
  function: ['symbol-method', 'text-[#b180d7]'],
  method: ['symbol-method', 'text-[#b180d7]'],
  variable: ['symbol-variable', 'text-[#75beff]'],
  interface: ['symbol-interface', 'text-[#75beff]'],
  heading: ['symbol-key', 'text-(--v-dim)'],
  key: ['symbol-key', 'text-(--v-dim)'],
  rule: ['symbol-class', 'text-[#ee9d28]']
};
