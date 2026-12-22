/** Android's terminal typeface, with every box, block and arrow a terminal program may print. */
export const ANDROID_MONO = "'Droid Sans Mono'";
/** For consoles in a browser and code editors. Symbols JetBrains Mono lacks come from the font above. */
export const CONSOLE_MONO = `'JetBrains Mono Variable', ${ANDROID_MONO}, Menlo, Consolas, monospace`;

let droid: Promise<unknown> | undefined;

/** A terminal measures its cells once, so its fonts must be there before it opens. Never rejects. */
export async function loadTerminalFont(family: string, size: number): Promise<void> {
  droid ??= new FontFace('Droid Sans Mono', 'url(/fonts/droid-sans-mono.woff2) format("woff2")')
    .load()
    .then((face) => document.fonts.add(face))
    .catch(() => undefined);
  await droid;
  await Promise.all([
    document.fonts.load(`${size}px ${family}`),
    document.fonts.load(`bold ${size}px ${family}`)
  ]).catch(() => undefined);
}
