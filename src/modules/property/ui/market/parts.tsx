import { useState } from 'react';
import type { ReactNode } from 'react';

/** A number field that only reports when typing is done, so the address does not change with every key. */
export function NumberField({
  value,
  onCommit,
  placeholder,
  className,
  label
}: {
  value: number;
  onCommit: (value: number) => void;
  placeholder: string;
  className?: string;
  label: string;
}): React.JSX.Element {
  const [text, setText] = useState(value ? value.toLocaleString('en-US') : '');
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value ? value.toLocaleString('en-US') : '');
  }
  const commit = (): void => {
    const next = Number(text.replace(/[^\d.]/g, '')) || 0;
    if (next !== value) onCommit(next);
  };
  return (
    <input
      aria-label={label}
      inputMode='numeric'
      value={text}
      placeholder={placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      className={className}
    />
  );
}

/** The place search of a site. Goes when the player presses enter or the button. */
export function PlaceField({
  value,
  onSearch,
  placeholder,
  className,
  children
}: {
  value: string;
  onSearch: (text: string) => void;
  placeholder: string;
  className?: string;
  children?: (submit: () => void) => ReactNode;
}): React.JSX.Element {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const submit = (): void => onSearch(text.trim());
  return (
    <form
      className='contents'
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <input
        aria-label={placeholder}
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        className={className}
      />
      {children?.(submit)}
    </form>
  );
}

/** Covers the page of the site, not the browser. */
export function Sheet({
  children,
  onClose,
  className
}: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      className='absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-black/55 p-3'
      role='dialog'
      aria-modal
      onClick={onClose}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
    >
      <div className={className} onClick={(event) => event.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
