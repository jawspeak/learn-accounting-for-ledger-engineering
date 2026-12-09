import { useId } from 'react';
import type { AccountId, AccountType, BalanceSheet as Sheet } from '@contracts';
import { abs, checkEquation } from './money';

/**
 * A read-only balance sheet for the T-accounts view (Before / After): the course's balance-sheet panel (same markup
 * and styles), with the Sandbox's bigint amounts, each shown at its account's scale.
 */
type Section = 'assets' | 'liabilities' | 'equity';
const SECTION: Record<AccountType, Section> = {
  asset: 'assets',
  'contra-asset': 'assets',
  liability: 'liabilities',
  'contra-liability': 'liabilities',
  equity: 'equity',
  'contra-equity': 'equity',
  revenue: 'equity',
  'contra-revenue': 'equity',
  expense: 'equity',
  dividend: 'equity',
};
/** Types that reduce their section's total. */
const REDUCES = new Set<AccountType>([
  'contra-asset',
  'contra-liability',
  'contra-equity',
  'contra-revenue',
  'expense',
  'dividend',
]);
const SECTION_LABEL: Record<Section, string> = {
  assets: 'Assets',
  liabilities: 'Liabilities',
  equity: 'Equity',
};

export function BalanceSheet({
  title,
  bs,
  accountIds,
  typeOf,
  nameOf,
  compareTo,
  format,
}: {
  title: string;
  bs: Sheet<bigint>;
  /** Accounts to list, in display order. Lines for other accounts in `bs` are appended. */
  accountIds: AccountId[];
  typeOf(id: AccountId): AccountType | undefined;
  nameOf(id: AccountId): string;
  /** Mark lines that differ from this balance sheet (the opening) and show the change. */
  compareTo?: Sheet<bigint>;
  /** An account's amount (at its scale), or a total when `accountId` is absent. */
  format(amount: bigint, accountId?: AccountId): string;
}) {
  const amountOf = new Map(bs.lines.map((l) => [l.accountId, l.amount]));
  const beforeOf = compareTo ? new Map(compareTo.lines.map((l) => [l.accountId, l.amount])) : null;
  const deltaOf = (id: AccountId) =>
    beforeOf ? (amountOf.get(id) ?? 0n) - (beforeOf.get(id) ?? 0n) : 0n;
  const ids = [
    ...accountIds,
    ...bs.lines.map((l) => l.accountId).filter((id) => !accountIds.includes(id)),
  ];
  const eq = checkEquation(bs, typeOf);
  const totals: Record<Section, bigint> = {
    assets: eq.assets,
    liabilities: eq.liabilities,
    equity: eq.equity,
  };
  const sections: Section[] = ['assets', 'liabilities', 'equity'];
  const titleId = useId();
  return (
    <section className="tab-bs" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      {sections.map((s) => {
        const lineIds = ids.filter((id) => {
          const t = typeOf(id);
          return t && SECTION[t] === s;
        });
        return (
          <div key={s} className="tab-bs-section">
            <h4>{SECTION_LABEL[s]}</h4>
            {lineIds.length === 0 ? (
              <p className="tab-bs-empty">—</p>
            ) : (
              <ul>
                {lineIds.map((id) => {
                  const t = typeOf(id)!;
                  const amt = amountOf.get(id) ?? 0n;
                  const delta = deltaOf(id);
                  return (
                    <li
                      key={id}
                      className={delta !== 0n ? 'is-changed' : undefined}
                      data-account={id}
                    >
                      <span className="tab-bs-name">
                        {nameOf(id)}
                        {REDUCES.has(t) && <span className="tab-bs-less"> (less)</span>}
                        {delta !== 0n && (
                          <span className={`tab-bs-delta ${delta > 0n ? 'is-up' : 'is-down'}`}>
                            <span aria-hidden="true">{delta > 0n ? ' ▲ ' : ' ▼ '}</span>
                            <span className="sr-only">{delta > 0n ? ' up ' : ' down '}</span>
                            {format(abs(delta), id)}
                          </span>
                        )}
                      </span>
                      <span className="tab-bs-amt">
                        {REDUCES.has(t) && amt !== 0n ? `(${format(amt, id)})` : format(amt, id)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="tab-bs-total">
              <span>Total {SECTION_LABEL[s].toLowerCase()}</span>
              <span>{format(totals[s])}</span>
            </p>
          </div>
        );
      })}
      <p className={`tab-eq ${eq.balanced ? 'is-ok' : 'is-bad'}`} data-testid="equation">
        <span aria-hidden="true">{eq.balanced ? '✓' : '✗'}</span>{' '}
        {eq.balanced ? 'A = L + E' : 'A ≠ L + E'}
        <span className="tab-eq-detail">
          {' '}
          {format(eq.assets)} {eq.balanced ? '=' : '≠'} {format(eq.liabilities)} +{' '}
          {format(eq.equity)}
        </span>
        <span className="sr-only">{eq.balanced ? ' (balanced)' : ' (not balanced)'}</span>
      </p>
    </section>
  );
}
