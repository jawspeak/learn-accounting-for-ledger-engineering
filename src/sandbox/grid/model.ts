/** Pure helpers for the Grid view. No React — easy to unit test. Accounts, opening balances and the entry checks
 *  are shared with the other views (../model). */
import type {
  Account,
  AccountId,
  AccountType,
  BalanceSheet,
  EntityBooks,
  EventRow,
  Side,
  TransactionRow,
} from '@contracts';
import { engine } from '@engine';
import { setCell } from '../../components/builder/model';
import { postedRows, typeResolver } from '../model';
import { computeBalances } from '../money';

/** Colour family for a type's header badge (contras share their parent's family). */
export type Tone = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' | 'dividend';
export function toneOf(t: AccountType): Tone {
  switch (t) {
    case 'asset':
    case 'contra-asset':
      return 'asset';
    case 'liability':
    case 'contra-liability':
      return 'liability';
    case 'equity':
    case 'contra-equity':
      return 'equity';
    case 'revenue':
    case 'contra-revenue':
      return 'revenue';
    case 'expense':
      return 'expense';
    case 'dividend':
      return 'dividend';
  }
}

export function updateRow(
  e: EntityBooks,
  i: number,
  f: (r: TransactionRow<bigint>) => TransactionRow<bigint>,
): EntityBooks {
  return { ...e, rows: e.rows.map((r, j) => (j === i ? f(r) : r)) };
}

/** Type into an account's debit or credit cell of entry `i` (one posting per account and side; 0 removes it). */
export function setAmount(
  e: EntityBooks,
  i: number,
  accountId: AccountId,
  side: Side,
  cents: bigint,
): EntityBooks {
  const type = e.accounts.find((a) => a.id === accountId)?.type ?? 'asset';
  // Typing an amount means this event does touch these books after all.
  return updateRow(e, i, (r) => {
    const next: EventRow = setCell(r, accountId, side, cents, type);
    delete next.none;
    return next;
  });
}

export function setLabel(e: EntityBooks, i: number, label: string): EntityBooks {
  return updateRow(e, i, (r) => {
    const next = { ...r };
    if (label) next.label = label;
    else delete next.label;
    return next;
  });
}

/** Balance per account on its normal side (opening + every posted line) — the same numbers the T-accounts show. */
export function sheetBalance(e: EntityBooks): BalanceSheet<bigint> {
  return computeBalances(postedRows(e.rows), typeResolver(e), e.opening);
}

/** Index of the first right-hand (liability/equity) account, when the columns are in A ‖ L/E order; else -1. */
export function equalsAt(accounts: Account[]): number {
  const left = (t: AccountType) => toneOf(t) === 'asset';
  const first = accounts.findIndex((a) => !left(a.type));
  if (first <= 0) return -1;
  return accounts.slice(first).every((a) => !left(a.type)) ? first : -1;
}

/** Each type's name in "…s normally have debit balances", and the usual innocent reason for the other side. */
const ABNORMAL: Record<AccountType, { plural: string; why: string }> = {
  asset: { plural: 'assets', why: 'more went out than it held, like an overdrawn bank account' },
  'contra-asset': {
    plural: 'contra-assets',
    why: 'more was written back than was ever set aside',
  },
  liability: {
    plural: 'liabilities',
    why: 'more was paid than was owed, so the other side now owes this entity',
  },
  'contra-liability': {
    plural: 'contra-liabilities',
    why: 'more was taken off the debt than it carried',
  },
  equity: { plural: 'equity accounts', why: 'losses and draws are bigger than what owners put in' },
  'contra-equity': {
    plural: 'contra-equity accounts',
    why: 'more was reissued than was bought back',
  },
  revenue: { plural: 'revenue accounts', why: 'refunds and reversals are bigger than the sales' },
  'contra-revenue': {
    plural: 'contra-revenue accounts',
    why: 'more discounts were reversed than were given',
  },
  expense: { plural: 'expenses', why: 'refunds are bigger than what was spent' },
  dividend: { plural: 'dividend accounts', why: 'more was reversed than was declared' },
};

/**
 * Why a balance is flagged "(abnormal)": it sits on the side opposite the account type's normal side. E.g. "Cash
 * has a credit balance: assets normally have debit balances. Check for a line on the wrong side — or more went
 * out than it held, like an overdrawn bank account."
 */
export function abnormalNote(name: string, type: AccountType): string {
  const normal = engine.normalSide(type);
  const word = (s: Side) => (s === 'dr' ? 'debit' : 'credit');
  const { plural, why } = ABNORMAL[type];
  return `${name || 'This account'} has a ${word(normal === 'dr' ? 'cr' : 'dr')} balance: ${plural} normally have ${word(normal)} balances. Check for a line on the wrong side — or ${why}.`;
}
