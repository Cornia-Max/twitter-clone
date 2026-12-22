/** The real page on the real X, outside of this world, in a tab of the player's own browser. */
export const viewOriginal = (url: string): void => void window.open(url, '_blank', 'noopener,noreferrer');
