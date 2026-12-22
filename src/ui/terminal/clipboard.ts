let last = '';

/** Copies text; the simulated phone also remembers it, for browsers that will not hand their clipboard back. */
export async function copyToClipboard(text: string): Promise<boolean> {
  last = text;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** What Paste inserts. Asks the browser first, which may ask the player for permission. */
export async function readClipboard(): Promise<string> {
  try {
    return (await navigator.clipboard.readText()) || last;
  } catch {
    return last;
  }
}
