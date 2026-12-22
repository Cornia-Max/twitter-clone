import { createContext, use, useCallback, useId, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { useAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import type { FormEvent, ReactNode } from 'react';

/* One form that behaves the same everywhere and looks like the site it stands on: every site gives it its classes. */

export interface Skin {
  field?: string;
  label: string;
  hint: string;
  input: string;
  /** Added to `input` for many lines. */
  area?: string;
  error: string;
  /** Added to `input` when something is wrong with it. */
  bad?: string;
  option: string;
  box: string;
  /** Written behind the label of what may stay empty, or of what may not. */
  optional?: string;
  required?: string;
}

export type Values = Record<string, string | undefined>;

interface Api {
  skin: Skin;
  values: Values;
  errors: Values;
  set: (name: string, value: string) => void;
  /** Says that a field has to be filled in, and with what message it complains. */
  need: (name: string, message: string | null) => (element: HTMLElement | null) => void;
}

const Context = createContext<Api | null>(null);
const useApi = (): Api => {
  const api = use(Context);
  if (!api) throw new Error('A field outside its form');
  return api;
};

/** What a logged in visitor finds filled in already. */
export function useKnown(service?: string): Values {
  const account = useAccount(service ?? 'google');
  return account ? { name: playerName(), email: account.email ?? playerEmail()?.email ?? '' } : {};
}

export function Form({
  skin,
  initial = {},
  onSend,
  submit,
  problem,
  className,
  children
}: {
  skin: Skin;
  initial?: Values;
  /** Returns what is still missing, by field name or under '' when it belongs to none. */
  onSend: (values: Values) => Values | void;
  submit: ReactNode;
  /** How the site shows a problem with the form as a whole. */
  problem: (text: string) => ReactNode;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Values>({});
  const needs = useRef(new Map<string, { message: string; element: HTMLElement }>());
  const set = useCallback((name: string, value: string) => {
    setValues((old) => ({ ...old, [name]: value }));
    setErrors(({ [name]: _, '': __, ...rest }) => rest);
  }, []);
  const need = useCallback(
    (name: string, message: string | null) => (element: HTMLElement | null) => {
      if (element && message) needs.current.set(name, { message, element });
      else needs.current.delete(name);
    },
    []
  );
  const send = (event: FormEvent): void => {
    event.preventDefault();
    const empty = [...needs.current].filter(([name]) => !values[name]?.trim());
    const found = empty.length
      ? Object.fromEntries(empty.map(([name, { message }]) => [name, message]))
      : (onSend(values) ?? {});
    setErrors(found);
    const [first] = Object.keys(found);
    const element = needs.current.get(first)?.element;
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element?.focus({ preventScroll: true });
  };
  const api = useMemo(() => ({ skin, values, errors, set, need }), [skin, values, errors, set, need]);
  return (
    <Context value={api}>
      <form noValidate onSubmit={send} className={className}>
        {children}
        {errors[''] && <div role='alert'>{problem(errors[''])}</div>}
        {submit}
      </form>
    </Context>
  );
}

/** Shows its children only while another field has one of these values. */
export function When({
  name,
  is,
  children
}: {
  name: string;
  is: string | string[];
  children: ReactNode;
}): ReactNode {
  const { values } = useApi();
  return [is].flat().includes(values[name] ?? '') ? children : null;
}

const Problem = ({ name }: { name: string }): React.JSX.Element | null => {
  const { skin, errors } = useApi();
  return errors[name] ? (
    <p className={skin.error} id={`${name}-problem`}>
      {errors[name]}
    </p>
  ) : null;
};

const REQUIRED = 'This field is required.';

export function Field({
  name,
  label,
  hint,
  rows,
  optional,
  message = REQUIRED,
  className,
  ...rest
}: {
  name: string;
  label?: ReactNode;
  hint?: ReactNode;
  rows?: number;
  optional?: boolean;
  message?: string;
  className?: string;
  placeholder?: string;
  type?: 'text' | 'email' | 'tel' | 'url';
  autoComplete?: string;
  'aria-label'?: string;
}): React.JSX.Element {
  const { skin, values, errors, set, need } = useApi();
  const id = useId();
  const ref = useMemo(() => need(name, optional ? null : message), [need, name, optional, message]);
  const shared = {
    ...rest,
    id,
    name,
    ref,
    value: values[name] ?? '',
    'aria-invalid': !!errors[name],
    className: cn(skin.input, rows && skin.area, errors[name] && skin.bad),
    onChange: ({ target }: { target: { value: string } }) => set(name, target.value)
  };
  return (
    <div className={cn(skin.field, className)}>
      {label && (
        <label htmlFor={id} className={skin.label}>
          {label}
          {optional ? skin.optional : skin.required}
        </label>
      )}
      {hint && <div className={skin.hint}>{hint}</div>}
      {rows ? <textarea {...shared} rows={rows} /> : <input type='text' {...shared} />}
      <Problem name={name} />
    </div>
  );
}

export function Pick({
  name,
  label,
  options,
  placeholder,
  message = REQUIRED,
  className
}: {
  name: string;
  label?: ReactNode;
  options: [value: string, label: string][];
  placeholder: string;
  message?: string;
  className?: string;
}): React.JSX.Element {
  const { skin, values, errors, set, need } = useApi();
  const id = useId();
  const ref = useMemo(() => need(name, message), [need, name, message]);
  return (
    <div className={cn(skin.field, className)}>
      {label && (
        <label htmlFor={id} className={skin.label}>
          {label}
          {skin.required}
        </label>
      )}
      <select
        id={id}
        name={name}
        ref={ref}
        value={values[name] ?? ''}
        onChange={(event) => set(name, event.target.value)}
        className={cn(skin.input, errors[name] && skin.bad)}
      >
        <option value=''>{placeholder}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      <Problem name={name} />
    </div>
  );
}

export function Choice({
  name,
  label,
  hint,
  options,
  optional,
  message = 'Please choose one.',
  className
}: {
  name: string;
  label?: ReactNode;
  hint?: ReactNode;
  options: [value: string, label: ReactNode][];
  optional?: boolean;
  message?: string;
  className?: string;
}): React.JSX.Element {
  const { skin, values, set, need } = useApi();
  const ref = useMemo(() => need(name, optional ? null : message), [need, name, optional, message]);
  return (
    <fieldset className={cn(skin.field, className)}>
      {label && (
        <legend className={skin.label}>
          {label}
          {optional ? skin.optional : skin.required}
        </legend>
      )}
      {hint && <div className={skin.hint}>{hint}</div>}
      {options.map(([value, text], index) => (
        <label key={value} className={skin.option}>
          <input
            ref={index ? undefined : ref}
            type='radio'
            name={name}
            value={value}
            checked={values[name] === value}
            onChange={() => set(name, value)}
            className={skin.box}
          />
          <span>{text}</span>
        </label>
      ))}
      <Problem name={name} />
    </fieldset>
  );
}

export function Tick({
  name,
  message = 'Please confirm this to go on.',
  className,
  children
}: {
  name: string;
  message?: string;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  const { skin, values, set, need } = useApi();
  const ref = useMemo(() => need(name, message), [need, name, message]);
  return (
    <div className={cn(skin.field, className)}>
      <label className={skin.option}>
        <input
          ref={ref}
          type='checkbox'
          name={name}
          checked={values[name] === 'yes'}
          onChange={(event) => set(name, event.target.checked ? 'yes' : '')}
          className={skin.box}
        />
        <span>{children}</span>
      </label>
      <Problem name={name} />
    </div>
  );
}
