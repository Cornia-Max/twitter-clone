export const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A number for a style, which needs no more digits than this. */
export const tidy = (value: number): string =>
  String(Number.isInteger(value) ? value : Number(value.toPrecision(8)));
