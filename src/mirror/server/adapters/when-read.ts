/** An adapter's script stands in the head of the page, so it has to wait for the rest. */
export const whenRead = (call: string): string =>
  `document.addEventListener('DOMContentLoaded',()=>{${call};});`;
