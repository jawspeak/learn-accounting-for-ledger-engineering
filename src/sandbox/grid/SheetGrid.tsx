import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { Account, AccountType, BalanceSheet, EntityBooks, EventRow, Side } from '@contracts';
import { engine } from '@engine';
import {
  addAccount,
  addEntry,
  entryCheck,
  isManualOrder,
  moveAccountInOrder,
  moveRow,
  nextRowId,
  orderedAccounts,
  orderedIds,
  removeRow,
  setOpening,
  updateAccount,
  nameTaken,
} from '../model';
import { useShowCodes } from '../codes';
import {
  abs,
  DEFAULT_SCALE,
  leadingZero,
  ScaleChip,
  ScaleInput,
  scaleOf,
  sum,
  useMoney,
} from '../money';
import { TagsField } from '../tags';
import { ContraParentSelect, NameTaken, TypeOptions, useRemoveAccount } from '../EntityPanels';
import { abnormalNote, equalsAt, setAmount, setLabel, sheetBalance, toneOf } from './model';

const SIDES: Side[] = ['dr', 'cr'];
const SIDE_WORD: Record<Side, string> = { dr: 'debit', cr: 'credit' };
/** Nav columns: 0 = event label, then two per account (Dr, Cr). */
const FIRST_AMOUNT_COL = 1;
/** Frozen left block: #, Description, Dr = Cr? */
const LEFT_COLS = 3;

/**
 * The grid itself. Every editable cell carries `data-nav="row:col"`; arrow keys / Enter move between them like a
 * spreadsheet (Left/Right only once the caret is at the edge of the text, so editing still works).
 */
export function SheetGrid({
  entity: e,
  onChange,
}: {
  entity: EntityBooks;
  onChange(e: EntityBooks): void;
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [descWidth, setDescWidth] = useStoredWidth();
  const removeAsking = useRemoveAccount();
  const [showOpening, setShowOpening] = useState(() => !!e.opening);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AccountType>('asset');
  const [newNumber, setNewNumber] = useState('');
  const [newScale, setNewScale] = useState(DEFAULT_SCALE);
  const show = useShowCodes();
  const money = useMoney();

  // One account order for every view: auto (A = L + E) or the manual order; ← → only in manual.
  const accounts = orderedAccounts(e);
  const manual = isManualOrder(e);
  // The same entries as the Journal — no padding rows; "+ Add entry" adds one. With no entries yet, one blank
  // placeholder entry is shown so there's somewhere to type; it isn't in the state (or a link) until you do.
  const placeholder = e.rows.length === 0;
  const rows = placeholder ? [{ id: nextRowId([]), postings: [] }] : e.rows;
  const n = rows.length;
  /** The entity with entry `ri` stored (typing into the placeholder creates it). */
  const stored = (ri: number) => (ri < e.rows.length ? e : addEntry(e, { blankLines: false }));
  const balance = sheetBalance(e);
  const eqAt = equalsAt(accounts);
  const lastCol = FIRST_AMOUNT_COL + accounts.length * 2 - 1;

  const focusCell = (r: number, c: number) => {
    const el = tableRef.current?.querySelector<HTMLElement>(`[data-nav="${r}:${c}"]`);
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLInputElement && el.type === 'text') el.select();
    return true;
  };

  const onNav = (ev: KeyboardEvent<HTMLElement>) => {
    const t = ev.target as HTMLElement;
    const nav = t.getAttribute('data-nav');
    if (!nav) return;
    const [r, c] = nav.split(':').map(Number) as [number, number];
    const text = t instanceof HTMLInputElement && t.type === 'text' ? t : null;
    const atStart = !text || (text.selectionStart === 0 && text.selectionEnd === 0);
    const atEnd =
      !text ||
      (text.selectionStart === text.value.length && text.selectionEnd === text.value.length);
    let to: [number, number] | null = null;
    if (ev.key === 'ArrowDown' || (ev.key === 'Enter' && !ev.shiftKey)) to = [r + 1, c];
    else if (ev.key === 'ArrowUp' || (ev.key === 'Enter' && ev.shiftKey)) to = [r - 1, c];
    else if (ev.key === 'ArrowLeft' && atStart) to = [r, c - 1];
    else if (ev.key === 'ArrowRight' && atEnd) to = [r, c + 1];
    if (!to) return;
    const [nr, nc] = to;
    if (nr < 0 || nr >= n || nc < 0 || nc > lastCol) return;
    if (focusCell(nr, nc)) ev.preventDefault();
  };

  const newClash = nameTaken(e.accounts, newName);
  const add = () => {
    const name = newName.trim();
    if (!name || newClash) return;
    const { entity, id } = addAccount(e, name, newType, undefined, newNumber, newScale);
    onChange(entity);
    setNewName('');
    setNewNumber('');
    // Jump to the new column's first debit cell (auto order may place it mid-grid), ready to type.
    const col = FIRST_AMOUNT_COL + orderedIds(entity).indexOf(id) * 2;
    setTimeout(() => focusCell(0, col));
  };

  const remove = (a: Account) => {
    const next = removeAsking(e, a);
    if (next) onChange(next);
  };

  /** Divider classes: a double rule before the first right-hand account (A ‖ = ‖ L + E), a rule between T's. */
  const colCls = (i: number, side?: Side) =>
    [
      'sh-col',
      `sh-tone-${toneOf(accounts[i]!.type)}`,
      side && `sh-${side}`,
      (side ?? 'dr') === 'dr' && (i === eqAt ? 'sh-eq-start' : 'sh-t-start'),
    ]
      .filter(Boolean)
      .join(' ');

  const balanceCells = (bs: BalanceSheet<bigint>, key: string) =>
    accounts.map((a, i) => {
      const amt = bs.lines.find((l) => l.accountId === a.id)?.amount ?? 0n;
      const normal = engine.normalSide(a.type);
      const shown: Side = amt < 0n ? (normal === 'dr' ? 'cr' : 'dr') : normal;
      return SIDES.map((s) => (
        <td key={`${key}-${a.id}-${s}`} className={`${colCls(i, s)} sh-num sh-bal`}>
          {s === shown ? money.fmt(abs(amt), scaleOf(a)) : money.fmt(0n)}
          {s === shown && amt < 0n && (
            <>
              {' '}
              <span className="sh-abnormal" title={abnormalNote(a.name, a.type)}>
                (abnormal)
              </span>
              <span className="sr-only">: {abnormalNote(a.name, a.type)}</span>
            </>
          )}
        </td>
      ));
    });

  const headRow = (label: string, cells: (a: Account, i: number) => ReactNode, className = '') => (
    <tr className={className}>
      <th scope="row" colSpan={LEFT_COLS} className="sh-left sh-head-label">
        {label}
        <ColumnResizer width={descWidth} onWidth={setDescWidth} />
      </th>
      {accounts.map((a, i) => (
        <th key={a.id} colSpan={2} className={`${colCls(i)} sh-head`} data-col={a.id}>
          {cells(a, i)}
        </th>
      ))}
      {/* the "Add account" cell spans these header rows */}
    </tr>
  );

  return (
    <div
      className="sh-scroll"
      role="region"
      aria-label="Spreadsheet: events and T-accounts"
      tabIndex={0}
      // The Description column's width (drag its edge); every sticky offset follows the variable.
      style={descWidth ? ({ '--sh-w2': `${descWidth}px` } as CSSProperties) : undefined}
    >
      <table className="sh-grid" ref={tableRef} onKeyDown={onNav}>
        <caption className="sr-only">
          Journal entries are rows; each account has a debit and a credit column. Arrow keys and
          Enter move between cells.
        </caption>
        <colgroup>
          <col className="sh-w-num" />
          <col className="sh-w-event" />
          <col className="sh-w-check" />
          {accounts.map((a) => SIDES.map((s) => <col key={`${a.id}-${s}`} className="sh-w-amt" />))}
          <col className="sh-w-add" />
        </colgroup>
        <thead>
          <tr className="sh-names">
            <th scope="col" colSpan={LEFT_COLS} className="sh-left sh-corner">
              <span className="sh-corner-title">Accounts</span>
              <ColumnResizer width={descWidth} onWidth={setDescWidth} primary />
            </th>
            {accounts.map((a, i) => (
              <th
                key={a.id}
                scope="colgroup"
                colSpan={2}
                className={`${colCls(i)} sh-head`}
                data-col={a.id}
              >
                <div className="sh-name-row">
                  <NameInput
                    name={a.name}
                    taken={(n) => nameTaken(e.accounts, n, a.id)}
                    onCommit={(name) => onChange(updateAccount(e, a.id, { name }))}
                  />
                </div>
                <ScaleChip scale={a.scale} />
                <div className="sh-col-tools">
                  {manual && (
                    <>
                      <button
                        type="button"
                        aria-label={`Move ${a.name} left`}
                        disabled={i === 0}
                        onClick={() => onChange(moveAccountInOrder(e, a.id, -1))}
                      >
                        <span aria-hidden="true">←</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${a.name} right`}
                        disabled={i === accounts.length - 1}
                        onClick={() => onChange(moveAccountInOrder(e, a.id, 1))}
                      >
                        <span aria-hidden="true">→</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${a.name}`}
                    title="Remove this account"
                    onClick={() => remove(a)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
              </th>
            ))}
            {/* spans the name, label, type and debit/credit header rows */}
            <th rowSpan={show ? 6 : 5} className="sh-add-col sh-add">
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  add();
                }}
              >
                <span className="sh-add-title">Add account</span>
                <input
                  aria-label="New account name"
                  placeholder="Name"
                  aria-invalid={newClash ? true : undefined}
                  className={newClash ? 'is-invalid' : undefined}
                  value={newName}
                  onChange={(ev) => setNewName(ev.target.value)}
                />
                {show && (
                  <input
                    aria-label="New account GL number"
                    placeholder="GL number"
                    value={newNumber}
                    onChange={(ev) => setNewNumber(ev.target.value)}
                  />
                )}
                <select
                  aria-label="New account type"
                  value={newType}
                  onChange={(ev) => setNewType(ev.target.value as AccountType)}
                >
                  <TypeOptions accounts={accounts} />
                </select>
                <ScaleInput value={newScale} onChange={setNewScale} />
                <button type="submit" className="btn" disabled={!newName.trim() || !!newClash}>
                  ＋ Add
                </button>
                {newClash && <NameTaken name={newClash.name} />}
              </form>
            </th>
          </tr>
          {show &&
            headRow('GL number', (a) => (
              <input
                className="sh-subtitle"
                aria-label={`${a.name} GL number`}
                placeholder="GL number"
                value={a.number ?? ''}
                onChange={(ev) => onChange(updateAccount(e, a.id, { number: ev.target.value }))}
              />
            ))}
          {headRow('Label', (a) => (
            <input
              className="sh-subtitle"
              aria-label={`${a.name} label`}
              placeholder="label"
              value={a.subtitle ?? ''}
              onChange={(ev) => onChange(updateAccount(e, a.id, { subtitle: ev.target.value }))}
            />
          ))}
          {/* Tags: short labels for discussion, shown as chips; click to edit them (comma-separated). */}
          {headRow('Tags', (a) => (
            <TagsField
              className="sh-subtitle"
              label={`${a.name} tags`}
              tags={a.tags}
              onTags={(tags) => onChange(updateAccount(e, a.id, { tags }))}
            />
          ))}
          {headRow('Account type', (a) => (
            <div className="sh-type-cell">
              <select
                className={`sh-type sh-tone-${toneOf(a.type)}`}
                aria-label={`${a.name} account type`}
                value={a.type}
                onChange={(ev) =>
                  onChange(updateAccount(e, a.id, { type: ev.target.value as AccountType }))
                }
              >
                <TypeOptions accounts={accounts} self={a.id} />
              </select>
              <ContraParentSelect
                label={`Account ${a.name} reduces`}
                accounts={accounts}
                type={a.type}
                self={a.id}
                value={a.contraOf}
                onChange={(id) => onChange(updateAccount(e, a.id, { contraOf: id }))}
              />
            </div>
          ))}
          <tr className="sh-sides">
            <th scope="col" className="sh-left sh-l1">
              #
            </th>
            <th scope="col" className="sh-left sh-l2">
              Description
            </th>
            <th scope="col" className="sh-left sh-l4">
              Dr = Cr?
              <ColumnResizer width={descWidth} onWidth={setDescWidth} />
            </th>
            {accounts.map((a, i) =>
              SIDES.map((s) => {
                // "Dr ▲ / Cr", as on every T: ▲ marks the side that increases this account (its normal side).
                const up = s === engine.normalSide(a.type);
                return (
                  <th
                    key={`${a.id}-${s}`}
                    scope="col"
                    className={colCls(i, s)}
                    title={up ? `${a.name} increases with a ${SIDE_WORD[s]}` : undefined}
                  >
                    <span aria-hidden="true">
                      {s === 'dr' ? 'Dr' : 'Cr'}
                      {up && <span className="sh-up"> ▲</span>}
                    </span>
                    <span className="sr-only">
                      {a.name} {SIDE_WORD[s]}
                      {up ? ' (increases)' : ''}
                    </span>
                  </th>
                );
              }),
            )}
          </tr>
          {showOpening && (
            <tr className="sh-opening">
              <th scope="row" colSpan={LEFT_COLS} className="sh-left sh-head-label">
                Opening balance
                <ColumnResizer width={descWidth} onWidth={setDescWidth} />
              </th>
              {accounts.map((a, i) => {
                const amt = e.opening?.lines.find((l) => l.accountId === a.id)?.amount ?? 0n;
                const normal = engine.normalSide(a.type);
                return SIDES.map((s) => (
                  <td key={`${a.id}-${s}`} className={`${colCls(i, s)} sh-num`}>
                    {s === normal && (
                      <MoneyCell
                        label={`Opening balance ${a.name}`}
                        cents={amt}
                        scale={scaleOf(a)}
                        allowNegative
                        onChange={(c) => onChange(setOpening(e, a.id, c))}
                      />
                    )}
                  </td>
                ));
              })}
              <td className="sh-add-col" />
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map((row, ri) => {
            const n1 = ri + 1;
            const check = entryCheck(row);
            return (
              <tr key={row.id} data-row={ri}>
                <th scope="row" className="sh-left sh-l1 sh-rownum">
                  E{n1}
                </th>
                <td className="sh-left sh-l2">
                  <input
                    className="sh-event"
                    data-nav={`${ri}:0`}
                    aria-label={`Entry ${n1} description`}
                    placeholder={row.label ? '' : 'What happened?'}
                    value={row.label ?? ''}
                    onChange={(ev) => onChange(setLabel(stored(ri), ri, ev.target.value))}
                  />
                  {/* Entry tools (the same entries as the Journal): move up / down, remove. */}
                  {!placeholder && (
                    <span className="sh-row-tools">
                      <button
                        type="button"
                        aria-label={`Move entry ${n1} up`}
                        disabled={ri === 0}
                        onClick={() => onChange(moveRow(e, ri, -1))}
                      >
                        <span aria-hidden="true">↑</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Move entry ${n1} down`}
                        disabled={ri >= e.rows.length - 1}
                        onClick={() => onChange(moveRow(e, ri, 1))}
                      >
                        <span aria-hidden="true">↓</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove entry ${n1}`}
                        title="Remove this entry"
                        onClick={() => onChange(removeRow(e, ri))}
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                    </span>
                  )}
                </td>
                <td className="sh-left sh-l4 sh-check">
                  <ColumnResizer width={descWidth} onWidth={setDescWidth} />
                  {(row as EventRow).none && (
                    <span className="note" title="This event has no entry in these books">
                      no entry
                    </span>
                  )}
                  {check.started &&
                    (check.balanced ? (
                      <span className="is-ok">
                        <span aria-hidden="true">✓</span>
                        <span className="sr-only">Balanced</span>
                      </span>
                    ) : check.missingAccount ? (
                      <span className="is-bad" title="A line has no account yet (see the Journal)">
                        <span aria-hidden="true">✗</span>
                        <span className="sr-only"> A line has no account yet</span>
                      </span>
                    ) : (
                      <span
                        className="is-bad"
                        title={`Dr ${money.fmt(check.dr)} ≠ Cr ${money.fmt(check.cr)}`}
                      >
                        <span aria-hidden="true">✗</span> {money.fmt(abs(check.dr - check.cr))}
                        <span className="sr-only">
                          {' '}
                          Unbalanced: debits {money.fmt(check.dr)}, credits {money.fmt(check.cr)}
                        </span>
                      </span>
                    ))}
                </td>
                {accounts.map((a, i) =>
                  SIDES.map((s, si) => (
                    <td key={`${a.id}-${s}`} className={`${colCls(i, s)} sh-num`}>
                      <MoneyCell
                        nav={`${ri}:${FIRST_AMOUNT_COL + i * 2 + si}`}
                        label={`Entry ${n1} ${a.name} ${SIDE_WORD[s]}`}
                        cents={sum(
                          row.postings
                            .filter((p) => p.accountId === a.id && p.side === s)
                            .map((p) => p.amount),
                        )}
                        scale={scaleOf(a)}
                        lines={
                          row.postings.filter(
                            (p) => p.accountId === a.id && p.side === s && p.amount > 0,
                          ).length
                        }
                        onChange={(c) => onChange(setAmount(stored(ri), ri, a.id, s, c))}
                      />
                    </td>
                  )),
                )}
                <td className="sh-add-col" />
              </tr>
            );
          })}
        </tbody>
        {/* Balances at the bottom, like the total under each T: opening (if shown at the top) + every entry. */}
        <tfoot>
          <tr className="sh-balance">
            <th scope="row" colSpan={LEFT_COLS} className="sh-left sh-head-label">
              Balance
              <ColumnResizer width={descWidth} onWidth={setDescWidth} />
            </th>
            {balanceCells(balance, 'balance')}
            <td className="sh-add-col" />
          </tr>
        </tfoot>
      </table>
      <div className="sh-below">
        <button
          type="button"
          className="sh-add-row"
          onClick={() => {
            // From the placeholder, keep it (now stored) and add the next one below it.
            onChange(addEntry(stored(n - 1), { blankLines: false }));
            setTimeout(() => focusCell(n, 0));
          }}
        >
          <span aria-hidden="true">＋ </span>Add entry
        </button>
        <button
          type="button"
          className="sh-add-row"
          onClick={() => setShowOpening((o) => !o)}
          aria-pressed={showOpening}
        >
          {showOpening ? 'Hide opening balances' : '＋ Opening balances'}
        </button>
      </div>
      {accounts.length === 0 && (
        <p className="sh-empty">
          Add your first account on the right — start with the one you’re sure changes (often{' '}
          <strong>Cash</strong>).
        </p>
      )}
    </div>
  );
}

// ---- Description column width: drag (or ← →) its right edge; remembered in this browser only ----

const WIDTH_KEY = 'sbx-grid-description-width';
const MIN_W = 120;
const MAX_W = 640;
const clampW = (w: number) => Math.round(Math.max(MIN_W, Math.min(MAX_W, w)));

/** The Description width in px, or null for the default. A viewer convenience: storage may be unavailable. */
function useStoredWidth(): [number | null, (w: number | null) => void] {
  const [w, setW] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem(WIDTH_KEY));
      return v ? clampW(v) : null;
    } catch {
      return null;
    }
  });
  const set = (next: number | null) => {
    setW(next);
    try {
      if (next === null) localStorage.removeItem(WIDTH_KEY);
      else localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      // storage blocked: the width just isn't remembered
    }
  };
  return [w, set];
}

/**
 * A grip on the thick line between the frozen left columns and the accounts: drag it (in any row) to widen or
 * narrow the left block — its Description column takes the change. Double-click resets. Only the header's grip
 * (`primary`) is a focusable separator (arrow keys); the rest are extra mouse targets along the same line.
 */
function ColumnResizer({
  width,
  onWidth,
  primary,
}: {
  width: number | null;
  onWidth(w: number | null): void;
  primary?: boolean;
}) {
  const current = (el: HTMLElement) =>
    width ??
    el.closest('table')!.querySelector<HTMLElement>('thead .sh-l2')!.getBoundingClientRect().width;
  const a11y = primary
    ? {
        role: 'separator',
        'aria-orientation': 'vertical' as const,
        'aria-label': 'Resize the Description column',
        'aria-valuemin': MIN_W,
        'aria-valuemax': MAX_W,
        'aria-valuenow': width ?? undefined,
        tabIndex: 0,
      }
    : { 'aria-hidden': true, tabIndex: -1 };
  return (
    <span
      {...a11y}
      className="sh-resizer"
      title="Drag to widen or narrow the left columns (double-click resets)"
      onPointerDown={(ev) => {
        ev.preventDefault();
        const el = ev.currentTarget;
        el.setPointerCapture(ev.pointerId);
        // While dragging, the whole line stays lit (and the cursor stays col-resize), even off the grip.
        const table = el.closest('table');
        table?.classList.add('is-resizing');
        const startX = ev.clientX;
        const startW = current(el);
        const move = (m: PointerEvent) => onWidth(clampW(startW + m.clientX - startX));
        const up = () => {
          table?.classList.remove('is-resizing');
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
      onDoubleClick={() => onWidth(null)}
      onKeyDown={(ev) => {
        const step = ev.shiftKey ? 64 : 16;
        if (ev.key === 'ArrowRight') onWidth(clampW(current(ev.currentTarget) + step));
        else if (ev.key === 'ArrowLeft') onWidth(clampW(current(ev.currentTarget) - step));
        else return;
        ev.preventDefault();
        ev.stopPropagation(); // not the grid's cell navigation
      }}
    />
  );
}

/** Account name: free editing (it may be blank while retyping); only non-blank names no other account has are
 *  saved — a taken one is flagged until it's changed (leaving the field restores the saved name). */
function NameInput({
  name,
  onCommit,
  taken,
}: {
  name: string;
  onCommit(name: string): void;
  taken(name: string): Account | undefined;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clash = draft !== null ? taken(draft) : undefined;
  return (
    <>
      {/* Two lines, wrapping, so a long name fits a narrow column instead of being cut off. Enter finishes
          (a name has no line breaks). */}
      <textarea
        className={`sh-name${clash ? ' is-invalid' : ''}`}
        aria-label={`Account name: ${name}`}
        aria-invalid={clash ? true : undefined}
        rows={2}
        spellCheck={false}
        value={draft ?? name}
        onFocus={() => setDraft(name)}
        onBlur={() => setDraft(null)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            ev.currentTarget.blur();
          }
        }}
        onChange={(ev) => {
          const v = ev.target.value.replace(/\s*\n\s*/g, ' ');
          setDraft(v);
          if (v.trim() && !taken(v)) onCommit(v);
        }}
      />
      {clash && <NameTaken name={clash.name} />}
    </>
  );
}

/** A money cell: "$1,200" at rest, a plain number while editing; non-numeric keystrokes are rejected. */
function MoneyCell({
  cents,
  onChange,
  label,
  nav,
  allowNegative,
  lines = 1,
  scale,
}: {
  cents: bigint;
  /** The account's decimal places: what can be typed, and how it's shown. */
  scale: number;
  onChange(c: bigint): void;
  label: string;
  nav?: string;
  allowNegative?: boolean;
  /** How many journal lines make up this cell. A split (2+) shows its total read-only: typing one number here
   *  would merge the lines, so they're edited in the Journal. */
  lines?: number;
}) {
  const money = useMoney();
  const [draft, setDraft] = useState<string | null>(null);
  const rest = cents === 0n ? '' : money.fmt(cents, scale);
  if (lines > 1)
    return (
      <span className="sh-split" title={`${lines} journal lines — edit them in the Journal`}>
        <input
          type="text"
          readOnly
          className="sh-amt"
          data-nav={nav}
          aria-label={`${label} (${lines} lines; edit in the Journal)`}
          value={rest}
        />
        <span className="sh-split-note" aria-hidden="true">
          {lines} lines
        </span>
      </span>
    );
  return (
    <input
      type="text"
      inputMode={allowNegative ? 'text' : 'decimal'}
      autoComplete="off"
      className="sh-amt"
      data-nav={nav}
      aria-label={label}
      value={draft ?? rest}
      onFocus={() => setDraft(money.input(cents))}
      onBlur={() => setDraft(null)}
      onChange={(ev) => {
        const typed = leadingZero(ev.target.value);
        const parsed = money.parse(typed, scale, allowNegative);
        if (parsed === null) return;
        setDraft(typed);
        if (parsed !== cents) onChange(parsed);
      }}
    />
  );
}
