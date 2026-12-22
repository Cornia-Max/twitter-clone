import { describe, expect, it } from 'vitest';
import { PATHS, pathTo, placeOf } from './app';
import type { ProductId } from '../../engine/chat/products';
import type { Place } from './app';

describe('addresses of the chat apps', () => {
  it('leads every page back to itself', () => {
    for (const product of Object.keys(PATHS) as ProductId[])
      for (const page of Object.keys(PATHS[product]) as Place['page'][])
        expect(placeOf(product, pathTo(product, page, 'abc')).page).toBe(page);
  });

  it('opens the settings at the tab in the address', () => {
    expect(placeOf('claude', '/settings/billing')).toEqual({ page: 'settings', tab: 'billing' });
    expect(placeOf('chatgpt', '/settings')).toEqual({ page: 'settings', tab: 'general' });
  });

  it('reads the question and temporary chats', () => {
    expect(placeOf('chatgpt', '/?q=hello%20there&temporary-chat=true')).toEqual({
      page: 'home',
      query: 'hello there',
      temporary: true
    });
  });
});
