/**
 * Decimal precision per account ("scale"). Every Sandbox account has a scale — 2 by default (cents), 0 for whole
 * units, 4 for 1/10,000ths, up to 18 (e.g. a token with 18 decimals) — fixed when the account is created.
 *
 * - **In a file (and a link)**, an amount is an integer at its account's scale, as a string of digits: scale 2,
 *   "100" = $1.00; scale 4, "12345" = $1.2345 and "30" = $0.0030.
 * - **In memory**, every amount is a `bigint` at one common scale, the "unit" — the finest any account uses
 *   (`SandboxState.unit`, absent = 2). Sums across accounts are exact integer sums, so ∑Dr = ∑Cr works across
 *   scales (1.23 Dr against 1.2300 Cr balances) at any precision.
 *
 * `fromFile` / `toFile` convert at the edges (link, import, export); `withUnit` raises the unit when an account
 * with a finer scale is added. The balance helpers below are the Sandbox's bigint versions of the engine's.
 */
import { createContext, useContext, useMemo, useState } from 'react';
import type {
  AccountId,
  AccountType,
  BalanceSheet,
  FileAmount,
  Posting,
  SandboxFile,
  SandboxState,
  Side,
  TransactionRow,
} from '@contracts';

export const DEFAULT_SCALE = 2;
/** Up to 18 decimal places (amounts are bigints: exact at any size). */
export const MAX_SCALE = 18;

export const scaleOf = (a?: { scale?: number }) => a?.scale ?? DEFAULT_SCALE;
export const unitOf = (s: { unit?: number }) => s.unit ?? DEFAULT_SCALE;
const p10 = (n: number) => 10n ** BigInt(n);
export const abs = (a: bigint) => (a < 0n ? -a : a);
export const sum = (xs: Iterable<bigint>) => {
  let t = 0n;
  for (const x of xs) t += x;
  return t;
};

/** "$0.00" at scale 2, "$0.0000" at scale 4: an empty amount's placeholder. */
export const zeroAt = (scale: number) => (scale ? `$0.${'0'.repeat(scale)}` : '$0');

/** "$0.01" — the smallest amount an account at this scale can hold. */
export const smallestAt = (scale: number) => (scale ? `$0.${'0'.repeat(scale - 1)}1` : '$1');

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** A tiny label for an account's precision, its smallest unit as a power of ten: "×10⁻⁴" (scale 4). */
export const scaleChip = (scale: number) =>
  scale === 0 ? '×10⁰' : `×10⁻${[...String(scale)].map((d) => SUPERSCRIPT[Number(d)]).join('')}`;

/**
 * An amount held at `unit` decimal places, as money. With `scale` (an account's amount): exactly that many decimals,
 * or none when it's a whole number — "$1,200", "$44.20", "$0.0030". Without (a total, which may mix scales): as many
 * as it needs, at least two — "$44.20", "$1.2345".
 */
export function formatUnits(units: bigint, unit: number, scale?: number): string {
  const a = abs(units);
  const whole = a / p10(unit);
  const frac = a % p10(unit);
  let f = '';
  if (frac !== 0n) {
    const digits = frac.toString().padStart(unit, '0');
    const needed = digits.replace(/0+$/, '');
    // Never hide a nonzero digit, even if it's finer than the account's scale.
    f = digits.slice(0, Math.max(needed.length, scale ?? Math.min(2, unit)));
  }
  const s = `$${whole.toLocaleString('en-US')}${f ? `.${f}` : ''}`;
  return units < 0n ? `−${s}` : s;
}

/** For an input field: plain digits, as many decimals as needed — 4420n at unit 2 → "44.2"; 0 → "". */
export function unitsToInput(units: bigint, unit: number): string {
  if (units === 0n) return '';
  const a = abs(units);
  const f = (a % p10(unit)).toString().padStart(unit, '0').replace(/0+$/, '');
  return `${units < 0n ? '-' : ''}${a / p10(unit)}${f ? `.${f}` : ''}`;
}

/**
 * What's typed in an amount field, with a 0 before a leading decimal point: "." → "0.", "-.5" → "-0.5" — so
 * ".01" can be typed from its first keystroke, and the field shows what it means.
 */
export function leadingZero(typed: string): string {
  return typed.replace(/^(\s*-?)\./, '$10.');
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
): bigint | null {
  const s = input.replace(/[\s,$]/g, '');
  if (s === '' || (allowNegative && s === '-')) return 0n;
  const num = scale > 0 ? `(\\d+\\.?\\d{0,${scale}}|\\.\\d{1,${scale}})` : '\\d+\\.?';
  if (!new RegExp(`^${allowNegative ? '-?' : ''}${num}$`).test(s)) return null;
  const neg = s.startsWith('-');
  const [i = '', f = ''] = s.replace('-', '').split('.');
  const v =
    (BigInt(i || '0') * p10(scale) + BigInt(f.padEnd(scale, '0') || '0')) * p10(unit - scale);
  return neg ? -v : v;
}

// ---- converting a whole state ----

type Scales = Map<string, Map<AccountId, number>>;
const scalesOf = (s: { entities: SandboxState['entities'] }): Scales =>
  new Map(s.entities.map((e) => [e.id, new Map(e.accounts.map((a) => [a.id, scaleOf(a)]))]));
const scaleIn = (m: Scales, entity: string, account: AccountId) =>
  m.get(entity)?.get(account) ?? DEFAULT_SCALE;

/** Every posting and opening amount, mapped (and retyped: file ↔ memory). */
function mapAmounts<A, B>(
  s: SandboxState<A>,
  fn: (amount: A, entity: string, account: AccountId) => B,
): SandboxState<B> {
  const lines = (entity: string, ps: Posting<A>[]): Posting<B>[] =>
    ps.map((p) => ({ ...p, amount: fn(p.amount, entity, p.accountId) }));
  const sheet = (entity: string, bs: BalanceSheet<A>): BalanceSheet<B> => ({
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
export const finestScale = (s: { entities: SandboxState['entities'] }) =>
  Math.max(DEFAULT_SCALE, ...s.entities.flatMap((e) => e.accounts.map(scaleOf)));

function withUnitField<A>(s: SandboxState<A>, unit: number): SandboxState<A> {
  const out: SandboxState<A> = { ...s, unit };
  if (unit === DEFAULT_SCALE) delete out.unit;
  return out;
}

/** A file amount (a string of digits) → a bigint. */
export const fromFileAmount = (a: FileAmount): bigint => BigInt(a);
/** A bigint → a file amount: always a string of digits. */
export const toFileAmount = (a: bigint): FileAmount => a.toString();

/** A file's state (amounts at each account's scale) → in memory (bigints at the finest scale). */
export function fromFile(s: SandboxFile): SandboxState {
  const unit = finestScale(s);
  const m = scalesOf(s);
  return withUnitField(
    mapAmounts(s, (a, e, id) => fromFileAmount(a) * p10(unit - scaleIn(m, e, id))),
    unit,
  );
}

/** In memory → a file's state: each amount back at its account's scale, and every account's scale written out. */
export function toFile(s: SandboxState): SandboxFile {
  const unit = unitOf(s);
  const m = scalesOf(s);
  const out = withUnitField(
    mapAmounts(s, (a, e, id) => toFileAmount(a / p10(unit - Math.min(unit, scaleIn(m, e, id))))),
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

// ---- balances (the engine's, in bigints) ----

export const normalSide = (t: AccountType): Side =>
  t === 'asset' ||
  t === 'expense' ||
  t === 'dividend' ||
  t === 'contra-liability' ||
  t === 'contra-equity' ||
  t === 'contra-revenue'
    ? 'dr'
    : 'cr';

export const rowTotals = (row: TransactionRow<bigint>) => {
  const dr = sum(row.postings.filter((p) => p.side === 'dr').map((p) => p.amount));
  const cr = sum(row.postings.filter((p) => p.side === 'cr').map((p) => p.amount));
  return { dr, cr, balanced: dr === cr && dr > 0n };
};

/** Each account's balance on its normal side (negative = abnormal), from the opening and the rows. */
export function computeBalances(
  rows: TransactionRow<bigint>[],
  typeOf: (id: AccountId) => AccountType | undefined,
  opening?: BalanceSheet<bigint>,
): BalanceSheet<bigint> {
  const bal = new Map<AccountId, bigint>();
  for (const l of opening?.lines ?? [])
    bal.set(l.accountId, (bal.get(l.accountId) ?? 0n) + l.amount);
  for (const row of rows)
    for (const p of row.postings) {
      const delta = p.side === normalSide(typeOf(p.accountId) ?? 'asset') ? p.amount : -p.amount;
      bal.set(p.accountId, (bal.get(p.accountId) ?? 0n) + delta);
    }
  return { lines: [...bal].map(([accountId, amount]) => ({ accountId, amount })) };
}

export interface Equation {
  assets: bigint;
  liabilities: bigint;
  equity: bigint;
  balanced: boolean;
}
/** A = L + E, with contras, expenses and dividends reducing their section. */
export function checkEquation(
  bs: BalanceSheet<bigint>,
  typeOf: (id: AccountId) => AccountType | undefined,
): Equation {
  let assets = 0n;
  let liabilities = 0n;
  let equity = 0n;
  for (const { accountId, amount } of bs.lines)
    switch (typeOf(accountId)) {
      case 'asset':
        assets += amount;
        break;
      case 'contra-asset':
        assets -= amount;
        break;
      case 'liability':
        liabilities += amount;
        break;
      case 'contra-liability':
        liabilities -= amount;
        break;
      case 'equity':
      case 'revenue':
        equity += amount;
        break;
      case 'contra-equity':
      case 'contra-revenue':
      case 'expense':
      case 'dividend':
        equity -= amount;
        break;
      default:
        break;
    }
  return { assets, liabilities, equity, balanced: assets === liabilities + equity };
}

// ---- in the views ----

export const UnitContext = createContext(DEFAULT_SCALE);

/** Money at the Sandbox's unit: format an amount (an account's at its scale, or a total), parse what's typed. */
export function useMoney() {
  const unit = useContext(UnitContext);
  return useMemo(
    () => ({
      unit,
      fmt: (units: bigint, scale?: number) => formatUnits(units, unit, scale),
      parse: (text: string, scale: number, allowNegative = false) =>
        parseUnits(text, scale, unit, allowNegative),
      input: (units: bigint) => unitsToInput(units, unit),
    }),
    [unit],
  );
}
export type MoneyApi = ReturnType<typeof useMoney>;

/** An account's precision as a tiny chip ("×10⁻⁴"), shown when it isn't the usual 2 (cents). */
export function ScaleChip({ scale }: { scale?: number }) {
  if (scale === undefined || scale === DEFAULT_SCALE) return null;
  return (
    <span
      className="sbx-scale-chip"
      title={`Scale ${scale}: amounts in units of 10^-${scale} — ${scale} decimal place${scale === 1 ? '' : 's'}, smallest amount ${smallestAt(scale)}`}
    >
      {scaleChip(scale)}
    </span>
  );
}

/** A new account's scale: a number, 0–18 (2 = cents). Fixed once the account exists. */
export function ScaleInput({
  value,
  onChange,
  label = 'New account scale (decimal places)',
}: {
  value: number;
  onChange(scale: number): void;
  label?: string;
}) {
  return (
    <span className="sbx-scale-input">
      <input
        type="number"
        min={0}
        max={MAX_SCALE}
        step={1}
        aria-label={label}
        title={`Decimal places for this account's amounts, 0–${MAX_SCALE} (2 = cents) — fixed once it's created`}
        value={value}
        onChange={(e) => {
          const n = Math.trunc(Number(e.target.value));
          if (Number.isFinite(n)) onChange(Math.max(0, Math.min(MAX_SCALE, n)));
        }}
      />
      <span className="note" aria-hidden="true">
        {scaleChip(value)}
      </span>
    </span>
  );
}

/**
 * An amount input for one account: typed as a decimal with at most its scale's decimals (other keystrokes are
 * rejected), shown as money at rest ("$1.2345"), as plain digits while editing. The draft is kept while typing so
 * "1.", "-" or "0.00" aren't reformatted under the cursor.
 */
export function ScaledInput({
  amount,
  scale,
  onAmount,
  allowNegative,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  amount: bigint;
  scale: number;
  onAmount(amount: bigint): void;
  allowNegative?: boolean;
}) {
  const money = useMoney();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode={allowNegative ? 'text' : 'decimal'}
      autoComplete="off"
      {...rest}
      value={draft ?? (amount === 0n ? '' : money.fmt(amount, scale))}
      onFocus={(e) => {
        setDraft(money.input(amount));
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setDraft(null);
        rest.onBlur?.(e);
      }}
      onChange={(e) => {
        const typed = leadingZero(e.target.value);
        const parsed = money.parse(typed, scale, allowNegative);
        if (parsed === null) return;
        setDraft(typed);
        if (parsed !== amount) onAmount(parsed);
      }}
    />
  );
}
