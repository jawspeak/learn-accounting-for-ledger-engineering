/**
 * Decimal precision per account ("scale"). Every Sandbox account has a scale — 2 by default (cents), 0 for whole
 * units, 4 for 1/10,000ths… — fixed when the account is created.
 *
 * - **In a file (and a link)**, an amount is an integer at its account's scale: scale 2, 100 = $1.00; scale 4,
 *   12345 = $1.2345 and 30 = $0.0030.
 * - **In memory**, every amount is an integer at one common scale, the "unit" — the finest any account uses
 *   (`SandboxState.unit`, absent = 2). So sums across accounts are plain integer sums, ∑Dr = ∑Cr works across
 *   scales (1.23 Dr against 1.2300 Cr balances), and the engine needs no changes.
 *
 * `fromFile` / `toFile` convert at the edges (link, import, export); `withUnit` raises the unit when an account
 * with a finer scale is added.
 */
import { createContext, useContext, useMemo } from 'react';
import type { AccountId, BalanceSheet, Posting, SandboxState } from '@contracts';
import type { AmountCodec } from '../components/builder/AmountInput';

export const DEFAULT_SCALE = 2;
/** Up to 8 decimal places (amounts stay exact integers up to ~$90M at the finest scale). */
export const MAX_SCALE = 8;

export const scaleOf = (a?: { scale?: number }) => a?.scale ?? DEFAULT_SCALE;
export const unitOf = (s: { unit?: number }) => s.unit ?? DEFAULT_SCALE;
const p10 = (n: number) => 10 ** n;

/** "$0.00" at scale 2, "$0.0000" at scale 4: an empty amount's placeholder. */
export const zeroAt = (scale: number) => (scale ? `$0.${'0'.repeat(scale)}` : '$0');

/** "1 = $0.01" — what one unit of an account at this scale is worth. */
export const scaleHint = (scale: number) =>
  scale === 0 ? '1 = $1' : `1 = $0.${'0'.repeat(scale - 1)}1`;

/**
 * An amount held at `unit` decimal places, as money. With `scale` (an account's amount): exactly that many decimals,
 * or none when it's a whole number — "$1,200", "$44.20", "$0.0030". Without (a total, which may mix scales): as many
 * as it needs, at least two — "$44.20", "$1.2345".
 */
export function formatUnits(units: number, unit: number, scale?: number): string {
  const abs = Math.abs(units);
  const whole = Math.floor(abs / p10(unit));
  const frac = abs - whole * p10(unit);
  let f = '';
  if (frac !== 0) {
    const digits = String(frac).padStart(unit, '0');
    const needed = digits.replace(/0+$/, '');
    // Never hide a nonzero digit, even if it's finer than the account's scale.
    f = digits.slice(0, Math.max(needed.length, scale ?? Math.min(2, unit)));
  }
  const s = `$${whole.toLocaleString('en-US')}${f ? `.${f}` : ''}`;
  return units < 0 ? `−${s}` : s;
}

/** For an input field: plain digits, as many decimals as needed — 4420 at unit 2 → "44.2"; 0 → "". */
export function unitsToInput(units: number, unit: number): string {
  if (units === 0) return '';
  const abs = Math.abs(units);
  const whole = Math.floor(abs / p10(unit));
  const f = String(abs - whole * p10(unit))
    .padStart(unit, '0')
    .replace(/0+$/, '');
  return `${units < 0 ? '-' : ''}${whole}${f ? `.${f}` : ''}`;
}

/**
 * Typed money → an amount at `unit`, allowing at most `scale` decimals ("1.2345" at scale 4; "1.23" at scale 2;
 * "1.234" at scale 2 is rejected). Accepts "$1,200.50", "44.", ".5". Empty (or a lone "-") → 0; invalid → null.
 */
export function parseUnits(
  input: string,
  scale: number,
  unit: number,
  allowNegative = false,
): number | null {
  const s = input.replace(/[\s,$]/g, '');
  if (s === '' || (allowNegative && s === '-')) return 0;
  const num = scale > 0 ? `(\\d+\\.?\\d{0,${scale}}|\\.\\d{1,${scale}})` : '\\d+\\.?';
  if (!new RegExp(`^${allowNegative ? '-?' : ''}${num}$`).test(s)) return null;
  const neg = s.startsWith('-');
  const [i = '', f = ''] = s.replace('-', '').split('.');
  const v =
    (Number(i || '0') * p10(scale) + Number(f.padEnd(scale, '0') || '0')) * p10(unit - scale);
  if (!Number.isSafeInteger(v)) return null;
  return neg && v !== 0 ? -v : v;
}

// ---- converting a whole state ----

type Scales = Map<string, Map<AccountId, number>>;
const scalesOf = (s: SandboxState): Scales =>
  new Map(s.entities.map((e) => [e.id, new Map(e.accounts.map((a) => [a.id, scaleOf(a)]))]));
const scaleIn = (m: Scales, entity: string, account: AccountId) =>
  m.get(entity)?.get(account) ?? DEFAULT_SCALE;

/** Every posting and opening amount, mapped. */
function mapAmounts(
  s: SandboxState,
  fn: (amount: number, entity: string, account: AccountId) => number,
): SandboxState {
  const lines = (entity: string, ps: Posting[]) =>
    ps.map((p) => ({ ...p, amount: fn(p.amount, entity, p.accountId) }));
  const sheet = (entity: string, bs: BalanceSheet): BalanceSheet => ({
    ...bs,
    lines: bs.lines.map((l) => ({ ...l, amount: fn(l.amount, entity, l.accountId) })),
  });
  return {
    ...s,
    scenarios: s.scenarios.map((sc) => ({
      ...sc,
      events: sc.events.map((ev) => ({
        ...ev,
        lines: Object.fromEntries(Object.entries(ev.lines).map(([e, ps]) => [e, lines(e, ps)])),
      })),
      opening: Object.fromEntries(Object.entries(sc.opening).map(([e, bs]) => [e, sheet(e, bs)])),
    })),
  };
}

/** The finest scale any account uses (at least 2). */
export const finestScale = (s: SandboxState) =>
  Math.max(DEFAULT_SCALE, ...s.entities.flatMap((e) => e.accounts.map(scaleOf)));

const withUnitField = (s: SandboxState, unit: number): SandboxState => {
  const out: SandboxState = { ...s, unit };
  if (unit === DEFAULT_SCALE) delete out.unit;
  return out;
};

/** A file's state (amounts at each account's scale) → in memory (amounts at the finest scale). */
export function fromFile(s: SandboxState): SandboxState {
  const unit = finestScale(s);
  const m = scalesOf(s);
  return withUnitField(
    mapAmounts(s, (a, e, id) => a * p10(unit - scaleIn(m, e, id))),
    unit,
  );
}

/** In memory → a file's state: each amount back at its account's scale, and every account's scale written out. */
export function toFile(s: SandboxState): SandboxState {
  const unit = unitOf(s);
  const m = scalesOf(s);
  const out = withUnitField(
    mapAmounts(s, (a, e, id) => Math.round(a / p10(unit - Math.min(unit, scaleIn(m, e, id))))),
    DEFAULT_SCALE,
  );
  return {
    ...out,
    entities: out.entities.map((e) => ({
      ...e,
      accounts: e.accounts.map((a) => ({ ...a, scale: scaleOf(a) })),
    })),
  };
}

/** After a change: if an account now has a finer scale than the unit, raise the unit (and every amount). */
export function withUnit(s: SandboxState): SandboxState {
  const need = finestScale(s);
  const unit = unitOf(s);
  if (need <= unit) return s;
  return withUnitField(
    mapAmounts(s, (a) => a * p10(need - unit)),
    need,
  );
}

// ---- in the views ----

export const UnitContext = createContext(DEFAULT_SCALE);

/** Money at the Sandbox's unit: format an amount (an account's at its scale, or a total), parse what's typed. */
export function useMoney() {
  const unit = useContext(UnitContext);
  return useMemo(
    () => ({
      unit,
      fmt: (units: number, scale?: number) => formatUnits(units, unit, scale),
      parse: (text: string, scale: number, allowNegative = false) =>
        parseUnits(text, scale, unit, allowNegative),
      input: (units: number) => unitsToInput(units, unit),
    }),
    [unit],
  );
}
export type MoneyApi = ReturnType<typeof useMoney>;

/** An amount input's codec for one account: typed with at most its scale's decimals, shown at its scale. */
export const codecFor = (m: MoneyApi, scale: number): AmountCodec => ({
  toInput: m.input,
  format: (a) => m.fmt(a, scale),
  parse: (t, neg) => m.parse(t, scale, neg),
});

/** Choose a new account's scale: "2 · $0.01" (the default) … "8 · $0.00000001". Fixed once the account exists. */
export function ScaleSelect({
  value,
  onChange,
  label = 'New account scale (decimal places)',
  className,
}: {
  value: number;
  onChange(scale: number): void;
  label?: string;
  className?: string;
}) {
  return (
    <select
      className={className}
      aria-label={label}
      title="Decimal places for this account's amounts — fixed once it's created"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {Array.from({ length: MAX_SCALE + 1 }, (_, n) => (
        <option key={n} value={n}>
          {n} · {scaleHint(n).replace('1 = ', '')}
        </option>
      ))}
    </select>
  );
}
