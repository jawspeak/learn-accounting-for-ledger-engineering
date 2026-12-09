// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { MIN_ZOOM, PRINT_WIDTH_PX, gridZoom, usePrintPrep } from './print';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
});

describe('gridZoom', () => {
  it('leaves a grid that fits at full size', () => {
    expect(gridZoom(600)).toBe(1);
    expect(gridZoom(PRINT_WIDTH_PX)).toBe(1);
  });
  it('scales a wider grid down to the page, never past it', () => {
    const z = gridZoom(1500);
    expect(z).toBeLessThan(1);
    expect(1500 * z).toBeLessThanOrEqual(PRINT_WIDTH_PX);
  });
  it('stops at MIN_ZOOM, however wide', () => {
    expect(gridZoom(10_000)).toBe(MIN_ZOOM);
  });
});

describe('usePrintPrep', () => {
  it('prints light, then puts the theme back', () => {
    document.documentElement.dataset.theme = 'dark';
    renderHook(() => usePrintPrep());
    window.dispatchEvent(new Event('beforeprint'));
    expect(document.documentElement.dataset.theme).toBe('light');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('leaves no theme behind when none was set (the OS decides)', () => {
    renderHook(() => usePrintPrep());
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('afterprint'));
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
