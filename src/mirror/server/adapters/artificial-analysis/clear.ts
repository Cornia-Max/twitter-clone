/*
 * What is left when everything the page brings along has been drawn: boxes that stayed empty, and buttons that would need
 * something the page does not bring. Both go, together with what only belonged to them.
 */

const CONTENT = 'a[href], p, table, [data-model]';

const DEAD = [
  // The frame may not save files.
  'button[aria-label="Download chart as image"]',
  // "11 more notes" and "Add model from specific provider" fetch their texts and names from the site first.
  'button:has(> .lucide-plus):not([aria-controls])',
  'button:has(> span > .lucide-plus):not([aria-controls])'
];

/** Takes an element off the page together with everything around it that would be empty then. */
function takeOff(element: Element): void {
  let target = element;
  for (;;) {
    const parent = target.parentElement;
    if (!parent || parent.id || /^(MAIN|BODY|SECTION)$/.test(parent.tagName) || parent.children.length > 1)
      break;
    target = parent;
  }
  target.remove();
}

export function clear(document: Document): void {
  const all = (selector: string): Element[] => [...document.querySelectorAll(selector)];

  for (const box of all('[data-chart-scroll] > div, [id$="-chart"] div[style^="height:"]'))
    if (!box.children.length) takeOff(box.closest('[id$="-chart"]') ?? box);
  for (const label of all('span')) if (label.textContent === 'Pareto line') label.parentElement?.remove();
  for (const placeholder of all('.animate-pulse'))
    if (placeholder.isConnected) takeOff(placeholder.closest('.border.rounded-lg') ?? placeholder);
  for (const button of all(DEAD.join())) takeOff(button);
  for (const choice of all('section > * > [role=group], section > * > * > [role=group]'))
    if (!choice.parentElement?.parentElement?.querySelector(CONTENT)) takeOff(choice);

  // Tabs with nothing behind them, and sections with nothing in them.
  for (const panel of all('[role=tabpanel]')) {
    if (panel.children.length) continue;
    document.getElementById(panel.getAttribute('aria-labelledby') ?? '')?.remove();
    panel.remove();
  }
  for (const group of all('[id$="-tabs"]')) if (!group.querySelector('[role=tab]')) takeOff(group);
  for (const section of all('section[id]')) {
    if (section.querySelector(CONTENT)) continue;
    for (const link of all(`a[href="#${section.id}"]`)) link.remove();
    section.remove();
  }
}
