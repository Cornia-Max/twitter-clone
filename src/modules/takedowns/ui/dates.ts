/** 'December 22, 2026' */
export const mediumDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
