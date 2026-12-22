import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { enterSubmits } from '@/ui/enter-submits';

it('presses the last button of a dialog on Enter, unless it is off', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const save = vi.fn();
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const show = (disabled: boolean): void =>
    act(() =>
      root.render(
        <>
          <div onKeyDown={enterSubmits}>
            <input type='text' />
            <textarea />
          </div>
          <footer>
            <button type='button'>Cancel</button>
            <button type='button' disabled={disabled} onClick={save}>
              Save
            </button>
          </footer>
        </>
      )
    );
  const enter = (selector: string): void => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => void document.querySelector(selector)?.dispatchEvent(event));
  };
  show(true);
  enter('input');
  expect(save).not.toHaveBeenCalled();
  show(false);
  enter('textarea');
  expect(save).not.toHaveBeenCalled();
  enter('input');
  expect(save).toHaveBeenCalledOnce();
});
