import type { Account, AccountId, EntityBooks, Side } from '@contracts';
import { engine } from '@engine';
import '../components/animations/animations.css';
import { useScrollToAt } from '../lib/useScrollToAt';
import { BalanceSheet } from './BalanceSheet';
import { abs, computeBalances, scaleOf, useMoney, ScaleChip } from './money';
import { accountLabel, entityLabel, useShowCodes } from './codes';
import { ColumnOrderToggle } from './ColumnOrderToggle';
import { TagChips } from './tags';
import { SandboxLink } from './nav';
import { entryAnchor } from './JournalEditor';
import {
  orderMode,
  isPosted,
  orderedAccounts,
  postedRows,
  setOrderMode,
  summarize,
  typeResolver,
} from './model';
import { EntitySummaryLine, typeLabel } from './EntityPanels';
import './journal.css';

const SIDES: Side[] = ['dr', 'cr'];
const other = (s: Side): Side => (s === 'dr' ? 'cr' : 'dr');

/**
 * The T-accounts view: the current scenario's entries, organised by account — the general ledger. Every entity's
 * books side by side; one T per account that has an opening balance or appears in an entry (no empty T's), in
 * the entity's account order, A ‖ = ‖ L + E. Each amount is numbered by its journal entry and links back to it.
 * Read-only: you write entries in the Journal or the Grid.
 */
export function LedgerView({
  books,
  onBooksChange,
  at,
}: {
  books: EntityBooks[];
  onBooksChange(i: number, e: EntityBooks): void;
  at?: string;
}) {
  useScrollToAt(at);
  return (
    <div className="lv">
      {books.map((e, i) => (
        <EntityLedger key={e.id} entity={e} index={i} onChange={(x) => onBooksChange(i, x)} />
      ))}
    </div>
  );
}

function EntityLedger({
  entity: e,
  index,
  onChange,
}: {
  entity: EntityBooks;
  index: number;
  onChange(e: EntityBooks): void;
}) {
  const typeOf = typeResolver(e);
  const balances = computeBalances(postedRows(e.rows), typeOf, e.opening);
  const used = new Set<AccountId>([
    ...e.rows.flatMap((r) => r.postings.filter(isPosted).map((p) => p.accountId)),
    ...(e.opening?.lines ?? []).filter((l) => l.amount !== 0n).map((l) => l.accountId),
  ]);
  const shown = orderedAccounts(e).filter((a) => used.has(a.id));
  const left = shown.filter((a) => a.type === 'asset' || a.type === 'contra-asset');
  const liab = shown.filter((a) => a.type === 'liability' || a.type === 'contra-liability');
  const eq = shown.filter((a) => !left.includes(a) && !liab.includes(a));
  const show = useShowCodes();
  const money = useMoney();
  // An account's amount at its scale; a total (no account) with as many decimals as it needs.
  const fmtFor = (amount: bigint, id?: AccountId) =>
    money.fmt(amount, id ? scaleOf(e.accounts.find((a) => a.id === id)) : undefined);
  const nameOf = (id: AccountId) => {
    const a = e.accounts.find((x) => x.id === id);
    return a ? accountLabel(a, show) : id;
  };
  // The same rows in every T of this entity, so a row means the same thing everywhere: the opening balance
  // (if any T has one), then one row per entry, in order (blank where the entry doesn't touch the account),
  // then the ending balance.
  const layout: Layout = {
    opening: shown.some(
      (a) => (e.opening?.lines.find((l) => l.accountId === a.id)?.amount ?? 0) !== 0,
    ),
    entries: e.rows.flatMap((r, ri) => (r.postings.some(isPosted) ? [ri] : [])),
  };

  // One flow of T's per side of the equation. Each section's label sits above its first T (the other T's keep
  // an empty label slot so every T starts at the same height); the flow wraps only when it runs out of room.
  const flow = (sections: [string, Account[]][]) => (
    <div className="lv-taccts">
      {sections.flatMap(([label, list]) =>
        list.map((a, i) => (
          <div key={a.id} className="lv-titem">
            {i === 0 ? (
              <h4 className="lv-band-label">{label}</h4>
            ) : (
              <span className="lv-band-label" aria-hidden="true" />
            )}
            <TAccount entity={e} account={a} balance={balances} layout={layout} owner={index} />
          </div>
        )),
      )}
    </div>
  );

  return (
    <section
      className="lv-entity"
      id={`entity-${index + 1}`}
      aria-label={`${e.name || 'Unnamed entity'}’s ledger`}
    >
      <div className="lv-entity-head">
        <h2>{entityLabel(e, show, `Entity ${index + 1}`)}</h2>
        <ColumnOrderToggle
          mode={orderMode(e)}
          byNumber={show}
          disabled={e.accounts.length === 0}
          onChange={(m) => onChange(setOrderMode(e, m))}
        />
        <label className="sbx-check">
          <input
            type="checkbox"
            checked={e.showBalanceSheets}
            onChange={(ev) => onChange({ ...e, showBalanceSheets: ev.target.checked })}
          />
          Show balance sheets
        </label>
        <SandboxLink className="lv-edit" to={{ view: 'journal', entity: index }}>
          Edit in Journal
        </SandboxLink>
      </div>
      <EntitySummaryLine summary={summarize(e)} rows={e.rows.length} />
      {shown.length === 0 ? (
        <p className="note">
          No postings yet. Write entries in the{' '}
          <SandboxLink to={{ view: 'journal', entity: index }}>Journal</SandboxLink> or the{' '}
          <SandboxLink to={{ view: 'grid', entity: index }}>Grid</SandboxLink>, and each account you
          use gets a T here.
        </p>
      ) : (
        <>
          {/* The key to the (n) on every T: one line per entry, linking to it in the Journal. */}
          <ol className="lv-entries" aria-label="Entries">
            {layout.entries.map((ri) => {
              const r = e.rows[ri]!;
              const n = ri + 1;
              return (
                <li key={r.id}>
                  <SandboxLink
                    className="lv-ref"
                    to={{ view: 'journal', entity: index, at: entryAnchor(n) }}
                    title={`E${n} — open in the Journal`}
                  >
                    E{n}
                  </SandboxLink>{' '}
                  {r.label || <span className="note">No description</span>}
                  <span className="lv-entry-lines">
                    {r.postings
                      .filter(isPosted)
                      .map(
                        (p) =>
                          `${p.side === 'dr' ? 'Dr' : 'Cr'} ${nameOf(p.accountId)} ${fmtFor(p.amount, p.accountId)}`,
                      )
                      .join(' · ')}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="lv-ledger">
            <div className="lv-side">{flow([['Assets', left]])}</div>
            <div className="lv-eq" aria-hidden="true">
              =
            </div>
            <div className="lv-side">
              {flow([
                ['Liabilities', liab],
                ['Equity', eq],
              ])}
            </div>
          </div>
        </>
      )}
      {e.showBalanceSheets && (
        <div className="lv-bs">
          <BalanceSheet
            title="Before"
            bs={e.opening ?? { lines: [] }}
            accountIds={shown.map((a) => a.id)}
            typeOf={typeOf}
            nameOf={nameOf}
            format={fmtFor}
          />
          <BalanceSheet
            title="After"
            bs={balances}
            compareTo={e.opening ?? { lines: [] }}
            accountIds={shown.map((a) => a.id)}
            typeOf={typeOf}
            nameOf={nameOf}
            format={fmtFor}
          />
        </div>
      )}
    </section>
  );
}

/** The row structure shared by every T in an entity: an opening row (if any T has one), then these entries. */
interface Layout {
  opening: boolean;
  /** Row indices of the entries that post anything. */
  entries: number[];
}

/** One real T: the opening balance at the top, a row per entry (numbered; blank if untouched), the balance. */
function TAccount({
  entity: e,
  account: a,
  balance,
  layout,
  owner,
}: {
  entity: EntityBooks;
  account: Account;
  balance: { lines: { accountId: AccountId; amount: bigint }[] };
  layout: Layout;
  /** Which entity this T belongs to (its entry numbers link to that entity’s Journal). */
  owner: number;
}) {
  const show = useShowCodes();
  const money = useMoney();
  const fmt = (amount: bigint) => money.fmt(amount, scaleOf(a));
  const normal = engine.normalSide(a.type);
  const bal = balance.lines.find((l) => l.accountId === a.id)?.amount ?? 0n;
  const balSide = bal >= 0n ? normal : other(normal);
  const opening = e.opening?.lines.find((l) => l.accountId === a.id)?.amount ?? 0n;
  const lines = layout.entries.map((ri) => {
    const r = e.rows[ri]!;
    const sum = (s: Side) =>
      r.postings
        .filter((p) => p.accountId === a.id && p.side === s)
        .reduce((t, p) => t + p.amount, 0n);
    return { n: ri + 1, label: r.label, dr: sum('dr'), cr: sum('cr') };
  });

  return (
    <div
      className={`tacct inc-${normal}`}
      role="group"
      aria-label={`${a.name}, ${typeLabel(a.type).toLowerCase()} T-account (increases on the ${normal === 'dr' ? 'debit' : 'credit'} side), balance ${fmt(abs(bal))} ${balSide === 'dr' ? 'debit' : 'credit'}`}
    >
      <div className="tacct__head">
        <span className="tacct__name" title={a.name}>
          {accountLabel(a, show)}
        </span>
        <span className="tacct__type">
          {typeLabel(a.type)}
          <TagChips tags={a.tags} />
          <ScaleChip scale={a.scale} />
        </span>
      </div>
      <div className="tacct__t">
        <div className="tacct__sides" aria-hidden="true">
          {SIDES.map((s) => (
            <span key={s}>
              {s === 'dr' ? 'Dr' : 'Cr'}
              {s === normal && <span className="tacct__inc"> ▲</span>}
            </span>
          ))}
        </div>
        <ul className="tacct__body">
          {layout.opening && (
            <li className={`tacct__row is-opening${opening === 0n ? ' is-blank' : ''}`}>
              {SIDES.map((s) =>
                opening !== 0n && s === (opening > 0n ? normal : other(normal)) ? (
                  <span key={s} className={`tacct__cell tacct__${s}`}>
                    <span className="tacct__ref">Bal</span>
                    <span className="tacct__amt">{fmt(abs(opening))}</span>
                    <span className="visually-hidden">
                      {' '}
                      opening, {s === 'dr' ? 'debit' : 'credit'}
                    </span>
                  </span>
                ) : (
                  <span key={s} className={`tacct__cell tacct__${s}`} />
                ),
              )}
            </li>
          )}
          {lines.map((l) => (
            <li key={l.n} className={`tacct__row${l.dr || l.cr ? '' : ' is-blank'}`}>
              {SIDES.map((s) =>
                l[s] ? (
                  <span key={s} className={`tacct__cell tacct__${s}`}>
                    <SandboxLink
                      className="tacct__ref lv-ref"
                      to={{ view: 'journal', entity: owner, at: entryAnchor(l.n) }}
                      title={`E${l.n}${l.label ? `: ${l.label}` : ''} — open in the Journal`}
                    >
                      E{l.n}
                    </SandboxLink>
                    <span className="tacct__amt">{fmt(l[s])}</span>
                    <span className="visually-hidden"> {s === 'dr' ? 'debit' : 'credit'}</span>
                  </span>
                ) : (
                  <span key={s} className={`tacct__cell tacct__${s}`} />
                ),
              )}
            </li>
          ))}
          <li className="tacct__row tacct__total">
            {SIDES.map((s) => (
              <span
                key={s}
                className={`tacct__cell tacct__${s}${s === balSide ? ' is-total' : ''}`}
              >
                {s === balSide && (
                  <>
                    <span className="visually-hidden">balance </span>
                    <strong className="tacct__balval">{fmt(abs(bal))}</strong>
                  </>
                )}
              </span>
            ))}
          </li>
        </ul>
      </div>
    </div>
  );
}
