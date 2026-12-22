const scalar = (value: unknown): string =>
  typeof value === 'string' ? JSON.stringify(value) : String(value);

/** Just enough YAML for our own card reader to read parsed metadata back. */
export function stringify(value: unknown, depth = 0): string {
  const pad = '  '.repeat(depth);
  if (Array.isArray(value))
    return value
      .map((item) =>
        item && typeof item === 'object'
          ? `${pad}- ${stringify(item, depth + 1).slice((depth + 1) * 2)}`
          : `${pad}- ${scalar(item)}\n`
      )
      .join('');
  return Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== null && item !== undefined && !(Array.isArray(item) && !item.length))
    .map(([key, item]) =>
      typeof item === 'object'
        ? `${pad}${/^[\w-]+$/.test(key) ? key : JSON.stringify(key)}:\n${stringify(item, depth + 1)}`
        : `${pad}${/^[\w-]+$/.test(key) ? key : JSON.stringify(key)}: ${scalar(item)}\n`
    )
    .join('');
}
