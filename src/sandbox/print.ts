import { useEffect } from 'react';

/**
 * Printing the Sandbox (the menu's Print…, or ⌘P / Ctrl+P): print.css does most of it — the app and the editing
 * controls go, inputs read as plain text. Two things CSS can't do on its own happen here, just around printing:
 *  - Paper is light: a dark theme (chosen, or the OS's) is switched to light, then restored.
 *  - The Grid fits the page's width: it's scaled down (`--sh-print-zoom`) as far as it needs, never below
 *    MIN_ZOOM, past which it would be unreadable — print.css then says so on the page.
 */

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
  const grid = document.querySelector<HTMLElement>('.sh-grid');
  const scroll = grid?.closest<HTMLElement>('.sh-scroll');
  if (grid && scroll) {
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
    scroll?.style.removeProperty('--sh-print-zoom');
    scroll?.classList.remove('is-print-clipped');
  };
}

/** Get the page ready for paper on `beforeprint`, and put it back on `afterprint`. */
export function usePrintPrep() {
  useEffect(() => {
    let restore: (() => void) | null = null;
    const before = () => {
      restore?.();
      restore = prepare();
    };
    const after = () => {
      restore?.();
      restore = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, []);
}

/** The menu's Print…: after the menu has closed, so it's not caught mid-close. */
export function printSandbox() {
  window.requestAnimationFrame(() => window.print());
}
