import { describe, expect, it } from 'vitest';
import type { SandboxFile } from '@contracts';
import { schemas } from '@contracts';
import {
  formatUnits,
  fromFile,
  leadingZero,
  parseUnits,
  rowTotals,
  toFile,
  unitsToInput,
  withUnit,
} from './money';

describe('amounts at a scale', () => {
  it('format: an account’s amount at its scale (none when whole); a total with what it needs (≥ 2)', () => {
    expect(formatUnits(4420n, 2, 2)).toBe('$44.20');
    expect(formatUnits(120000n, 2, 2)).toBe('$1,200');
    expect(formatUnits(12345n, 4, 4)).toBe('$1.2345');
    expect(formatUnits(30n, 4, 4)).toBe('$0.0030'); // scale 4: 30 = $0.0030
    expect(formatUnits(12300n, 4, 2)).toBe('$1.23'); // a scale-2 account, held at unit 4
    expect(formatUnits(12300n, 4)).toBe('$1.23'); // a total
    expect(formatUnits(12345n, 4)).toBe('$1.2345');
    expect(formatUnits(-12345n, 4)).toBe('−$1.2345');
    expect(formatUnits(7n, 0, 0)).toBe('$7');
  });

  it('parse: decimals limited by the account’s scale, held at the unit', () => {
    expect(parseUnits('1.2345', 4, 4)).toBe(12345n);
    expect(parseUnits('0.003', 4, 4)).toBe(30n);
    expect(parseUnits('1.23', 2, 4)).toBe(12300n);
    expect(parseUnits('1.234', 2, 4)).toBeNull(); // a scale-2 account takes 2 decimals
    expect(parseUnits('1.5', 0, 2)).toBeNull();
    expect(parseUnits('12', 0, 2)).toBe(1200n);
    expect(parseUnits('$1,200.5', 2, 2)).toBe(120050n);
    expect(parseUnits('-3.10', 2, 2, true)).toBe(-310n);
    expect(parseUnits('-3.10', 2, 2)).toBeNull();
    expect(parseUnits('', 4, 4)).toBe(0n);
    // A leading decimal point gets its 0, so ".01" can be typed from the first keystroke.
    expect(leadingZero('.')).toBe('0.');
    expect(leadingZero('.001')).toBe('0.001');
    expect(leadingZero('-.5')).toBe('-0.5');
    expect(leadingZero('1.5')).toBe('1.5');
    expect(parseUnits(leadingZero('.'), 3, 3)).toBe(0n);
    expect(parseUnits(leadingZero('.001'), 3, 3)).toBe(1n);
    expect(parseUnits(leadingZero('-.'), 2, 2, true)).toBe(0n);
    expect(unitsToInput(12300n, 4)).toBe('1.23');
    expect(unitsToInput(-30n, 4)).toBe('-0.003');
  });

  it('scale 18 is exact: 1.000000000000000001 and a million of a token add up to the last digit', () => {
    const tiny = parseUnits('0.000000000000000001', 18, 18)!;
    const big = parseUnits('1,000,000.123456789012345678', 18, 18)!;
    expect(tiny).toBe(1n);
    expect(formatUnits(big + tiny, 18, 18)).toBe('$1,000,000.123456789012345679');
    expect(unitsToInput(big, 18)).toBe('1000000.123456789012345678');
    expect(parseUnits('0.0000000000000000001', 18, 18)).toBeNull(); // 19 decimals: too many
  });
});

describe('a file’s amounts (each at its account’s scale) ↔ memory (bigints at one unit)', () => {
  /** Dr Cash $1.23 (scale 2: 123) / Cr Fees $1.2300 (scale 4: 12300) — balanced, as in the user's example. */
  const file = (): SandboxFile => ({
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
                { accountId: 'cash', side: 'dr', amount: '123' },
                { accountId: 'fees', side: 'cr', amount: '12300' },
              ],
            },
          },
        ],
        opening: { co: { lines: [{ accountId: 'units', amount: '5' }] } },
      },
    ],
  });

  it('in memory every amount is at the finest scale, so 1.23 Dr = 1.2300 Cr; and back again exactly', () => {
    const mem = fromFile(file());
    expect(mem.unit).toBe(4);
    const lines = mem.scenarios[0]!.events[0]!.lines.co!;
    expect(lines.map((p) => p.amount)).toEqual([12300n, 12300n]);
    expect(rowTotals({ id: 'e1', postings: lines }).balanced).toBe(true);
    expect(mem.scenarios[0]!.opening.co!.lines[0]!.amount).toBe(50000n); // 5 whole units
    expect(toFile(mem)).toEqual(file());
  });

  it('adding a finer account raises the unit (and every amount with it); the file is unchanged', () => {
    const s = fromFile(file());
    s.entities[0]!.accounts.push({ id: 'fx', name: 'FX', type: 'asset', scale: 18 });
    const next = withUnit(s);
    expect(next.unit).toBe(18);
    expect(next.scenarios[0]!.events[0]!.lines.co![0]!.amount).toBe(1_230_000_000_000_000_000n);
    expect(toFile(next).scenarios).toEqual(file().scenarios);
    expect(withUnit(next)).toBe(next); // nothing finer: unchanged
  });

  it('every amount is a string of digits, exact at any size', () => {
    const f = file();
    f.entities[0]!.accounts.push({ id: 'eth', name: 'ETH', type: 'asset', scale: 18 });
    f.scenarios[0]!.opening.co!.lines.push({ accountId: 'eth', amount: '1234567890123456789' });
    expect(schemas.sandboxStateSchema.safeParse(f).success).toBe(true);
    const mem = fromFile(f);
    expect(mem.scenarios[0]!.opening.co!.lines[1]!.amount).toBe(1234567890123456789n);
    const back = toFile(mem);
    expect(back.scenarios[0]!.opening.co!.lines[1]!.amount).toBe('1234567890123456789');
    expect(back.scenarios[0]!.opening.co!.lines[0]!.amount).toBe('5'); // every amount is digits
  });

  it('the schema takes scales 0–18 and amounts only as digit strings', () => {
    const f = file();
    f.entities[0]!.accounts[0]!.scale = 19;
    expect(schemas.sandboxStateSchema.safeParse(f).success).toBe(false);
    const g = file();
    g.scenarios[0]!.events[0]!.lines.co![0]!.amount = '1.5';
    expect(schemas.sandboxStateSchema.safeParse(g).success).toBe(false);
    const n = JSON.parse(JSON.stringify(file()));
    n.scenarios[0].events[0].lines.co[0].amount = 123; // a JSON number: not the convention
    expect(schemas.sandboxStateSchema.safeParse(n).success).toBe(false);
  });
});
