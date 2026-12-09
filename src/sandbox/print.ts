import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/**
 * Printing the Sandbox (the menu's Print…, or ⌘P / Ctrl+P). While printing, the Sandbox renders the books in the
 * print scope — every scenario and entity, or just the current ones — as sections (PrintBooks); print.css hides
 * the screen's books, the app and the editing controls, and makes inputs read as plain text. Around printing:
 *  - Paper is light: a dark theme (chosen, or the OS's) is switched to light, then restored.
 *  - Each Grid fits the page's width: it's scaled down (`--sh-print-zoom`) as far as it needs, never below
 *    MIN_ZOOM, past which it would be unreadable — print.css then says so on the page.
 */

export interface PrintScope {
  scenarios: 'all' | 'current';
  /** Journal and Grid (T-accounts always prints every entity). */
  entities: 'all' | 'current';
}
export const DEFAULT_PRINT_SCOPE: PrintScope = { scenarios: 'all', entities: 'all' };

/** Usable width of a landscape page (Letter or A4, 0.4in margins) in CSS px — the narrower of the two. */
export const PRINT_WIDTH_PX = 975;
/** Below this the Grid's figures get too small to read on paper. */
export const MIN_ZOOM = 0.5;

/** How much to scale a grid `width` px wide (without its Add-account column) to fit the page. */
export function gridZoom(width: number, page = PRINT_WIDTH_PX): number {
  if (!(width > page)) return 1;
  return Math.max(MIN_ZOOM, Math.floor((page / width) * 100) / 100);
}

function prepare(): () => void {
  const root = document.documentElement;
  const theme = root.dataset.theme;
  root.dataset.theme = 'light';
  // Each printed Grid (one per entity and scenario), sized on its own.
  for (const scroll of document.querySelectorAll<HTMLElement>('.sbx-print-books .sh-scroll')) {
    const grid = scroll.querySelector<HTMLElement>('.sh-grid');
    if (!grid) continue;
    // The Add-account column isn't printed, so it doesn't count.
    const add = grid.querySelector<HTMLElement>('.sh-add-col');
    const width = grid.scrollWidth - (add?.offsetWidth ?? 0);
    const zoom = gridZoom(width);
    scroll.style.setProperty('--sh-print-zoom', String(zoom));
    scroll.classList.toggle('is-print-clipped', width * zoom > PRINT_WIDTH_PX + 1);
  }
  return () => {
    if (theme === undefined) delete root.dataset.theme;
    else root.dataset.theme = theme;
  };
}

/**
 * Get the page ready for paper on `beforeprint`, and put it back on `afterprint`. Returns whether it's printing:
 * true from `beforeprint` — rendered synchronously, so the print-only books exist when the page is laid out for
 * paper — until `afterprint`.
 */
export function usePrintPrep(): boolean {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    let restore: (() => void) | null = null;
    const before = () => {
      restore?.();
      flushSync(() => setPrinting(true));
      restore = prepare();
    };
    const after = () => {
      restore?.();
      restore = null;
      setPrinting(false);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      restore?.();
    };
  }, []);
  return printing;
}

/** The menu's Print…: after the menu has closed, so it's not caught mid-close. */
export function printSandbox() {
  window.requestAnimationFrame(() => window.print());
}
