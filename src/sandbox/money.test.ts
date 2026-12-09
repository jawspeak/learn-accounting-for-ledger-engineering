import { describe, expect, it } from 'vitest';
import type { SandboxState } from '@contracts';
import {
  formatUnits,
  fromFile,
  parseUnits,
  toFile,
  unitsToInput,
  withUnit,
} from './money';

describe('amounts at a scale', () => {
  it('format: an account’s amount at its scale (none when whole); a total with what it needs (≥ 2)', () => {
    expect(formatUnits(4420, 2, 2)).toBe('$44.20');
    expect(formatUnits(120000, 2, 2)).toBe('$1,200');
    expect(formatUnits(12345, 4, 4)).toBe('$1.2345');
    expect(formatUnits(30, 4, 4)).toBe('$0.0030'); // scale 4: 30 = $0.0030
    expect(formatUnits(12300, 4, 2)).toBe('$1.23'); // a scale-2 account, held at unit 4
    expect(formatUnits(12300, 4)).toBe('$1.23'); // a total
    expect(formatUnits(12345, 4)).toBe('$1.2345');
    expect(formatUnits(-12345, 4)).toBe('−$1.2345');
    expect(formatUnits(7, 0, 0)).toBe('$7');
  });

  it('parse: decimals limited by the account’s scale, held at the unit', () => {
    expect(parseUnits('1.2345', 4, 4)).toBe(12345);
    expect(parseUnits('0.003', 4, 4)).toBe(30);
    expect(parseUnits('1.23', 2, 4)).toBe(12300);
    expect(parseUnits('1.234', 2, 4)).toBeNull(); // a scale-2 account takes 2 decimals
    expect(parseUnits('1.5', 0, 2)).toBeNull();
    expect(parseUnits('12', 0, 2)).toBe(1200);
    expect(parseUnits('$1,200.5', 2, 2)).toBe(120050);
    expect(parseUnits('-3.10', 2, 2, true)).toBe(-310);
    expect(parseUnits('-3.10', 2, 2)).toBeNull();
    expect(parseUnits('', 4, 4)).toBe(0);
    expect(unitsToInput(12300, 4)).toBe('1.23');
    expect(unitsToInput(-30, 4)).toBe('-0.003');
  });
});

describe('a file’s amounts (each at its account’s scale) ↔ memory (one unit)', () => {
  /** Dr Cash $1.23 (scale 2: 123) / Cr Fees $1.2300 (scale 4: 12300) — balanced, as the user's example. */
  const file = (): SandboxState => ({
    v: 3,
    entities: [
      {
        id: 'co',
        name: 'Co',
        showBalanceSheets: false,
        accounts: [
          { id: 'cash', name: 'Cash', type: 'asset', scale: 2 },
          { id: 'fees', name: 'Fees', type: 'revenue', scale: 4 },
          { id: 'units', name: 'Units', type: 'asset', scale: 0 },
        ],
      },
    ],
    scenarios: [
      {
        id: 's',
        title: 'S',
        text: '',
        events: [
          {
            id: 'e1',
            lines: {
              co: [
                { accountId: 'cash', side: 'dr', amount: 123 },
                { accountId: 'fees', side: 'cr', amount: 12300 },
              ],
            },
          },
        ],
        opening: { co: { lines: [{ accountId: 'units', amount: 5 }] } },
      },
    ],
  });

  it('in memory every amount is at the finest scale, so 1.23 Dr = 1.2300 Cr; and back again exactly', () => {
    const mem = fromFile(file());
    expect(mem.unit).toBe(4);
    expect(mem.scenarios[0]!.events[0]!.lines.co!.map((p) => p.amount)).toEqual([12300, 12300]);
    expect(mem.scenarios[0]!.opening.co!.lines[0]!.amount).toBe(50000); // 5 whole units
    expect(toFile(mem)).toEqual(file());
  });

  it('adding a finer account raises the unit (and every amount with it); its amounts stay the same', () => {
    const s = fromFile(file());
    s.entities[0]!.accounts.push({ id: 'fx', name: 'FX', type: 'asset', scale: 6 });
    const next = withUnit(s);
    expect(next.unit).toBe(6);
    expect(next.scenarios[0]!.events[0]!.lines.co![0]!.amount).toBe(1230000);
    const back = toFile(next);
    expect(back.scenarios).toEqual(file().scenarios);
    expect(withUnit(next)).toBe(next); // nothing finer: unchanged
  });

  it('all at scale 2: memory and file are the same', () => {
    const s = file();
    s.entities[0]!.accounts = s.entities[0]!.accounts.map((a) => ({ ...a, scale: 2 }));
    s.scenarios[0]!.events[0]!.lines.co![1]!.amount = 123;
    const mem = fromFile(s);
    expect('unit' in mem).toBe(false);
    expect(mem).toEqual(s);
  });
});
