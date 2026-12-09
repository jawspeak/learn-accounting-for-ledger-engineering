// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { SandboxFile, SandboxState } from '@contracts';
import { engine } from '@engine';
import { parseHash, type SandboxView } from './router';
import SandboxRoute, { URL_DEBOUNCE_MS } from './SandboxRoute';
import { EXAMPLES } from '../../content/sandbox-examples';
import {
  addEntry,
  booksOf,
  emptyState,
  entryCheck,
  persistable,
  setLineAccount,
  setLineAmount,
  summarize,
  withBooks,
} from '../sandbox/model';
import { fromFile } from '../sandbox/money';

beforeEach(() => {
  vi.useFakeTimers();
  // replaceState, not location.hash: a hash assignment fires a (late) hashchange, which reloads the board.
  history.replaceState(null, '', '#/sandbox');
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The state currently in the URL (after the debounced write). */
function urlState(): SandboxFile | null {
  const r = parseHash(window.location.hash);
  return r.name === 'sandbox' && r.data ? engine.decodeSandbox(r.data) : null;
}
/** One entity's books in one scenario, from the URL — amounts as numbers (cents, at these tests' scale 2). */
const urlBooks = (scenario: number, entityId: string) => {
  const s = fromFile(urlState()!);
  const b = booksOf(
    s,
    scenario,
    s.entities.findIndex((e) => e.id === entityId),
  );
  return {
    rows: b.rows.map((r) => ({
      ...r,
      postings: r.postings.map((p) => ({ ...p, amount: Number(p.amount) })),
    })),
    opening: b.opening && {
      lines: b.opening.lines.map((l) => ({ ...l, amount: Number(l.amount) })),
    },
  };
};
const flush = () => act(() => vi.advanceTimersByTime(URL_DEBOUNCE_MS + 10));
const mount = (view: SandboxView, s?: SandboxState, entity = 0, scenario = 0) =>
  render(
    <SandboxRoute
      view={view}
      data={s ? engine.encodeState(persistable(s)) : undefined}
      scenario={scenario}
      entity={entity}
    />,
  );
/** "You and your bank": scenario 1 is "Borrow, then pay interest" (You: 2 entries; the bank: 2 entries). */
const bank = () => fromFile(EXAMPLES.find((x) => x.id === 'bank')!.build());
const LOAN = 1;
const mountLoan = (view: SandboxView, entity = 0) => mount(view, bank(), entity, LOAN);

describe('Journal view (the editor)', () => {
  it('write an entry: description, accounts, amounts; Dr = Cr status; saved in the link', () => {
    const s = emptyState();
    s.entities[0]!.accounts = [
      { id: 'cash', name: 'Cash', type: 'asset' },
      { id: 'checking', name: 'Checking Account', type: 'asset' },
    ];
    mount('journal', s);
    // No entries yet: a blank first entry is there to write into (no need for "+ Add entry").
    expect(screen.getByText(/Write your first entry/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove entry 1' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Entry 1 description'), {
      target: { value: 'Deposit cash' },
    });
    fireEvent.change(screen.getByLabelText('Entry 1 line 1 account'), {
      target: { value: 'checking' },
    });
    fireEvent.change(screen.getByLabelText('Entry 1 line 1 debit'), { target: { value: '44.24' } });
    expect(screen.getByText(/Debits \$44.24 ≠ credits \$0/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Entry 1 line 2 account'), {
      target: { value: 'cash' },
    });
    fireEvent.change(screen.getByLabelText('Entry 1 line 2 credit'), {
      target: { value: '44.24' },
    });
    // A balanced entry shows no status (only a problem is worth the space).
    expect(document.querySelector('.jx-status')).toBeNull();
    flush();
    const row = urlBooks(0, 'you').rows[0]!;
    expect(row.label).toBe('Deposit cash');
    // The link leaves out what the account already says (its type).
    expect(row.postings).toEqual([
      { accountId: 'checking', side: 'dr', amount: 4424 },
      { accountId: 'cash', side: 'cr', amount: 4424 },
    ]);
  });

  it('type under Dr or Cr: the line becomes a debit or a credit, and leaving the entry puts debits first', () => {
    mountLoan('journal');
    // Entry 1 is "Dr Checking $500 / Cr Loan Payable $500". Retype the debit under Cr…
    const dr = screen.getByLabelText('Entry 1 line 1 debit') as HTMLInputElement;
    fireEvent.focus(dr);
    fireEvent.change(dr, { target: { value: '' } });
    const cr = screen.getByLabelText('Entry 1 line 1 credit') as HTMLInputElement;
    fireEvent.change(cr, { target: { value: '500' } });
    expect(cr.closest('tr')!.className).toMatch(/is-cr/);
    // …and add a line, type its debit: still in the order written while you're in the entry.
    fireEvent.click(screen.getByRole('button', { name: 'Add a line to entry 1' }));
    fireEvent.change(screen.getByLabelText('Entry 1 line 3 debit'), { target: { value: '1000' } });
    const sides = () =>
      [...document.querySelectorAll('#entry-1 tr.jx-line')].map((tr) =>
        tr.classList.contains('is-cr') ? 'cr' : 'dr',
      );
    expect(sides()).toEqual(['cr', 'cr', 'dr']);
    // Leaving the entry sorts it: debits first.
    fireEvent.blur(document.querySelector('#entry-1')!, { relatedTarget: document.body });
    expect(sides()).toEqual(['dr', 'cr', 'cr']);
  });

  it('beside each amount: ▲ (green) when it increases the account, ▼ (red) when it decreases it', () => {
    mountLoan('journal'); // Entry 1: Dr Checking $500 / Cr Loan Payable $500; entry 2: Dr Interest / Cr Checking
    const mark = (label: string) =>
      screen.getByLabelText(label).closest('td')!.querySelector('.jx-eff')!;
    expect(mark('Entry 1 line 1 debit').className).toMatch(/is-up/);
    expect(mark('Entry 1 line 1 debit').getAttribute('title')).toBe(
      'Asset — this debit increases Checking Account',
    );
    expect(mark('Entry 1 line 2 credit').getAttribute('title')).toBe(
      'Liability — this credit increases Loan Payable',
    );
    // Paying interest out of checking: a credit to an asset decreases it.
    expect(mark('Entry 2 line 2 credit').className).toMatch(/is-down/);
    expect(mark('Entry 2 line 2 credit').textContent).toBe('▼ decreases the account');
    // No mark in the empty column of a line.
    expect(mark('Entry 1 line 1 credit').textContent).toBe('');
    // The account's type sits in the Account column, to the right of the account.
    const type = (label: string) =>
      screen.getByLabelText(label).closest('td')!.querySelector('.jx-acct-type')?.textContent;
    expect(type('Entry 1 line 1 account')).toBe('Asset');
    expect(type('Entry 1 line 2 account')).toBe('Liability');
  });

  it('half-written lines stay on screen but are left out of the link', () => {
    mountLoan('journal');
    fireEvent.click(screen.getByRole('button', { name: 'Add a line to entry 1' }));
    expect(screen.getByLabelText('Entry 1 line 3 account')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Entry 1 description'), { target: { value: 'Borrow' } });
    flush();
    expect(urlBooks(LOAN, 'you').rows[0]!.postings).toHaveLength(2);
    expect(screen.getByLabelText('Entry 1 line 3 account')).toBeTruthy();
  });

  it('a new account straight from a line’s account list', () => {
    mountLoan('journal');
    fireEvent.click(screen.getByRole('button', { name: /Add entry/ }));
    fireEvent.change(screen.getByLabelText('Entry 3 line 1 account'), {
      target: { value: '__new' },
    });
    const form = screen.getByRole('form', { name: 'New account' });
    fireEvent.change(within(form).getByLabelText('New account name'), { target: { value: 'Car' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add' }));
    expect((screen.getByLabelText('Entry 3 line 1 account') as HTMLSelectElement).value).toBe(
      'car',
    );
    expect(screen.getByText(/^Accounts \(6\)/)).toBeTruthy();
  });

  it('events move up / down and can be removed — for every entity, asking first if another has lines', () => {
    mountLoan('journal');
    fireEvent.click(screen.getByRole('button', { name: 'Move entry 2 up' }));
    expect((screen.getByLabelText('Entry 1 description') as HTMLInputElement).value).toBe(
      'Pay $5 interest',
    );
    // The bank has its entry for this event too, so removing it asks first.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Remove entry 1' }));
    expect(confirm.mock.calls[0]![0]).toMatch(
      /Remove E1 from every entity\? First Example Bank’s entry goes too/,
    );
    expect(screen.getByLabelText('Entry 2 description')).toBeTruthy(); // kept
    confirm.mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove entry 1' }));
    expect((screen.getByLabelText('Entry 1 description') as HTMLInputElement).value).toBe(
      'Borrow $500',
    );
    expect(screen.queryByLabelText('Entry 2 description')).toBeNull();
    // …and it's gone from the bank's books too (the same event).
    flush();
    expect(urlBooks(LOAN, 'bank').rows.map((r) => r.label)).toEqual(['Borrow $500']); // one name per event
    confirm.mockRestore();
  });

  it('every event shows the other side, can be marked "No entry", and flags a missing side', () => {
    mount('journal', fromFile(EXAMPLES.find((x) => x.id === 'fbo')!.build()), 0, 1); // S2 "Alice pays Bob"
    // Zap's E1: one linked-event button — no other entity books it ("⇄ 0"); click it for the list.
    const linked = screen.getByRole('button', { name: /^E1 in other entities/ });
    expect(linked.textContent).toMatch(/^⇄ 0/);
    fireEvent.click(linked);
    const list = screen.getByRole('group', { name: 'E1 in other entities' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['—First Example Bankno entry', '—Bob’s Bankno entry']);
    fireEvent.keyDown(document, { key: 'Escape' });
    // In the bank's journal, E1 is "No entry"; add one, and the scenario flags the missing side until filled.
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Entities' })).getByRole('tab', {
        name: 'First Example Bank',
      }),
    );
    expect(screen.getByTitle(/has no entry in First Example Bank’s books/).textContent).toMatch(
      /^No entry here/,
    );
    fireEvent.click(screen.getByRole('button', { name: '＋ Add one' }));
    expect(screen.getByLabelText('Entry 1 line 1 account')).toBeTruthy();
    expect(screen.getByText(/First Example Bank’s side is missing/)).toBeTruthy();
    const tab = within(screen.getByRole('tablist', { name: 'Scenarios' })).getAllByRole('tab')[1]!;
    expect(tab.textContent).toMatch(/^S2✗/);
    // Mark it "No entry" again: the scenario is fine.
    fireEvent.click(screen.getByRole('button', { name: 'No entry for entry 1' }));
    expect(tab.textContent).toMatch(/^S2✓/);
  });
});

describe('Accounts panel', () => {
  it('manual order: a list, so ↑ ↓ move an account earlier / later (the order the Grid shows left → right)', () => {
    mountLoan('journal');
    expect(
      screen.queryByRole('button', { name: /^Move (?!entry|scenario).* (up|down)$/ }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Manual' }));
    expect(
      screen.queryByRole('button', { name: /^Move (?!entry|scenario).* (left|right)$/ }),
    ).toBeNull();
    const names = () =>
      [
        ...document.querySelectorAll<HTMLInputElement>(
          '.sbx-accounts tbody input[aria-label^="Name of"]',
        ),
      ].map((i) => i.value);
    const before = names();
    fireEvent.click(screen.getByRole('button', { name: `Move ${before[1]} up` }));
    expect(names().slice(0, 2)).toEqual([before[1], before[0]]);
    expect(screen.getByRole('button', { name: `Move ${before[1]} up` })).toHaveProperty(
      'disabled',
      true,
    );
  });
});

describe('entities (Journal and Grid)', () => {
  it('tabs pick whose books; add, duplicate, rename and remove an entity', () => {
    mountLoan('journal');
    const tabs = screen.getByRole('tablist', { name: 'Entities' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['You', 'First Example Bank']);
    fireEvent.click(within(tabs).getByRole('tab', { name: 'First Example Bank' }));
    expect(screen.getByRole('tabpanel', { name: 'First Example Bank' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate entity' }));
    expect(within(tabs).getAllByRole('tab')).toHaveLength(3);
    expect(within(tabs).getByRole('tab', { selected: true }).textContent).toBe(
      'First Example Bank (copy)',
    );
    fireEvent.change(screen.getByLabelText('Entity name'), { target: { value: 'Bank 2' } });
    expect(within(tabs).getByRole('tab', { selected: true }).textContent).toBe('Bank 2');
    fireEvent.click(screen.getByRole('button', { name: 'Remove entity' }));
    expect(screen.getByRole('group', { name: 'Confirm remove entity' }).textContent).toMatch(
      /in all 3 scenarios/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(within(tabs).getAllByRole('tab')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: '+ Add entity' }));
    expect(within(tabs).getAllByRole('tab')).toHaveLength(3);
  });
});

/** Open one of the "⋯" menus (Sandbox menu, Scenario menu). */
const openMenu = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('scenarios', () => {
  it('tabs pick the scenario — "S1 ✓ title", like a test run; the URL remembers it; accounts carry over', () => {
    mount('journal', bank());
    const tabs = screen.getByRole('tablist', { name: 'Scenarios' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual([
      'S1✓Deposit cash (balances)',
      'S2✓Borrow, then pay interest (balances)',
      'S3✓Repay the loan (balances)',
    ]);
    expect((screen.getByLabelText('Entry 1 description') as HTMLInputElement).value).toBe(
      'Deposit cash',
    );
    fireEvent.click(within(tabs).getByRole('tab', { name: /Borrow, then pay interest/ }));
    expect(parseHash(window.location.hash)).toMatchObject({ scenario: 1 });
    expect((screen.getByLabelText('Entry 1 description') as HTMLInputElement).value).toBe(
      'Borrow $500',
    );
    // A new scenario: the same entities and accounts, empty books (no ✓ or ✗ yet).
    fireEvent.click(screen.getByRole('button', { name: '+ Add scenario' }));
    expect(within(tabs).getByRole('tab', { selected: true }).textContent).toBe('S4Scenario 4');
    // Its Journal shows only the blank first entry.
    expect((screen.getByLabelText('Entry 1 description') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('Entry 2 description')).toBeNull();
    expect(screen.getByText(/^Accounts \(5\)/)).toBeTruthy();
    // Rename it from the scenario's "⋯" menu.
    openMenu('Scenario menu');
    fireEvent.change(screen.getByLabelText('Scenario title'), { target: { value: 'Overdraft' } });
    expect(within(tabs).getByRole('tab', { selected: true }).textContent).toBe('S4Overdraft');
    flush();
    expect(urlState()!.scenarios.map((s) => s.title)).toEqual([
      'Deposit cash',
      'Borrow, then pay interest',
      'Repay the loan',
      'Overdraft',
    ]);
  });

  it('duplicate, move and remove a scenario (remove asks first)', () => {
    mount('journal', bank());
    const tabs = screen.getByRole('tablist', { name: 'Scenarios' });
    // The title, without the S-number and the check.
    const titles = () =>
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent!.replace(/^S\d+✓|\s\(balances\)$/g, ''));
    openMenu('Scenario menu');
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate scenario' }));
    expect(titles()[1]).toBe('Deposit cash (copy)');
    openMenu('Scenario menu');
    fireEvent.click(screen.getByRole('button', { name: 'Move scenario right' }));
    expect(titles()[2]).toBe('Deposit cash (copy)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove scenario' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(titles()).toEqual(['Deposit cash', 'Borrow, then pay interest', 'Repay the loan']);
  });

  it('a scenario whose books don’t balance shows ✗ on its tab', () => {
    const s = bank();
    s.scenarios[0]!.events[0]!.lines.you![0]!.amount = 9900n; // Dr $99 ≠ Cr $100
    mount('journal', s);
    const tab = within(screen.getByRole('tablist', { name: 'Scenarios' })).getAllByRole('tab')[0]!;
    expect(tab.textContent).toBe('S1✗Deposit cash (doesn’t balance)');
  });

  it('the story shows its first line; click it to read or edit it all', () => {
    mount('journal', bank());
    const line = screen.getByRole('button', { name: /You walk into First Example Bank/ });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    // (The whole story is also in the print-only heading; this is the one on screen.)
    const scenarios = within(screen.getByRole('region', { name: 'Scenarios' }));
    expect(scenarios.queryByText(/it now owes you \$100/)).toBeNull();
    fireEvent.click(line);
    expect(scenarios.getByText(/it now owes you \$100/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(
      (screen.getByLabelText('Scenario text (markdown)') as HTMLTextAreaElement).value,
    ).toMatch(/^You walk into/);
  });

  it('an example replaces everything — only after you say yes', () => {
    mount('journal', emptyState());
    openMenu('Sandbox menu');
    fireEvent.change(screen.getByLabelText('Example scenarios:'), { target: { value: 'fbo' } });
    expect(screen.getByRole('group', { name: 'Confirm replace' }).textContent).toMatch(
      /Replace everything/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('tablist', { name: 'Scenarios' }).textContent).toBe('S1Scenario 1');
    openMenu('Sandbox menu');
    fireEvent.change(screen.getByLabelText('Example scenarios:'), { target: { value: 'fbo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, replace' }));
    expect(
      within(screen.getByRole('tablist', { name: 'Scenarios' })).getAllByRole('tab'),
    ).toHaveLength(3);
    expect(
      within(screen.getByRole('tablist', { name: 'Entities' })).getAllByRole('tab'),
    ).toHaveLength(3);
  });

  it('the chart of accounts: every entity’s accounts with their labels, and which scenarios use them', () => {
    mount('journal', bank());
    // One table: a column per scenario (lines posted there), then the total.
    const table = screen.getByRole('table', { name: /^Chart of accounts/ });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Account',
      'Label',
      // "S1" on screen (as on the tabs); the full title for screen readers and as a tooltip.
      'S1Deposit cash',
      'S2Borrow, then pay interest',
      'S3Repay the loan',
      'Used in',
    ]);
    const you = within(table).getByRole('rowgroup', { name: 'You chart of accounts' });
    // ✓ where a scenario uses the account (an entry or an opening balance); "Used in" counts the scenarios.
    const cells = (name: string) =>
      [...within(you).getByRole('rowheader', { name }).closest('tr')!.children].map((c) =>
        c.querySelector('[aria-hidden="true"]')?.textContent === '✓' ? '✓' : c.textContent,
      );
    expect(cells('Checking Account')).toEqual([
      'Checking Account',
      'At the bank',
      '✓',
      '✓',
      '✓',
      '3 of 3',
    ]);
    expect(cells('Cash')).toEqual(['Cash', 'In your wallet', '✓', '', '', '1 of 3']);
    expect(within(you).getByText(/5 accounts/)).toBeTruthy();
    // An account no scenario posts to is marked.
    const s = bank();
    s.entities[0]!.accounts.push({ id: 'savings', name: 'Savings', type: 'asset' });
    cleanup();
    mount('journal', s);
    const you2 = screen.getByRole('rowgroup', { name: 'You chart of accounts' });
    expect(
      within(you2).getByRole('rowheader', { name: 'Savings' }).closest('tr')!.textContent,
    ).toBe('Savingsunused');
    expect(within(you2).getByText(/1 unused/)).toBeTruthy();
  });
});

describe('account tags', () => {
  /** "You and your bank", with tags on Checking Account. */
  const tagged = () => {
    const s = bank();
    s.entities[0]!.accounts.find((a) => a.id === 'checking')!.tags = [
      'GL Acct',
      'Interest-bearing deposit',
    ];
    return s;
  };
  const chips = (root: HTMLElement) =>
    [...root.querySelectorAll('.sbx-tag')].map((t) => [t.textContent, t.getAttribute('title')]);
  const expected = [
    ['GL Acct', 'GL Acct'],
    ['Interest-b…', 'Interest-bearing deposit'], // the first 10 characters, the rest in the tooltip
  ];

  it('show beside the account in the Journal, the T-accounts, the Grid and the chart of accounts', () => {
    mount('journal', tagged()); // S1: Checking is entry 1's debit
    const line = screen.getByLabelText('Entry 1 line 1 account').closest('td')!;
    expect(chips(line)).toEqual(expected);
    const chart = screen.getByRole('table', { name: /^Chart of accounts/ });
    expect(chips(within(chart).getByRole('rowheader', { name: /^Checking Account/ }))).toEqual(
      expected,
    );
    cleanup();
    mount('taccounts', tagged());
    const t = screen.getByRole('group', { name: /^Checking Account, asset T-account/ });
    expect(chips(t)).toEqual(expected);
    cleanup();
    mount('grid', tagged());
    // In the Grid, once: the Tags row (not repeated under the name).
    const head = screen.getByLabelText('Account name: Checking Account').closest('th')!;
    expect(chips(head)).toEqual([]);
    const field = screen.getByRole('button', { name: /^Checking Account tags: GL Acct/ });
    expect(chips(field)).toEqual(expected);
  });

  it('in the Grid, click the chips to edit them in place', () => {
    mount('grid', tagged());
    fireEvent.click(screen.getByRole('button', { name: /^Checking Account tags:/ }));
    const input = screen.getByLabelText<HTMLInputElement>('Checking Account tags');
    expect(input.value).toBe('GL Acct, Interest-bearing deposit');
    fireEvent.change(input, { target: { value: 'GL Acct, review' } });
    fireEvent.blur(input);
    flush();
    expect(urlState()!.entities[0]!.accounts.find((a) => a.id === 'checking')!.tags).toEqual([
      'GL Acct',
      'review',
    ]);
    expect(
      chips(screen.getByRole('button', { name: /^Checking Account tags:/ })).map((c) => c[0]),
    ).toEqual(['GL Acct', 'review']);
  });

  it('are edited as comma-separated text, and saved tidy (trimmed, no blanks or repeats)', () => {
    mount('journal', bank());
    fireEvent.change(screen.getByLabelText('Tags of Cash'), {
      target: { value: ' GL Acct, , petty cash,GL Acct' },
    });
    flush();
    expect(urlState()!.entities[0]!.accounts.find((a) => a.id === 'cash')!.tags).toEqual([
      'GL Acct',
      'petty cash',
    ]);
    // Clearing them leaves no field at all.
    fireEvent.change(screen.getByLabelText('Tags of Cash'), { target: { value: '' } });
    flush();
    expect('tags' in urlState()!.entities[0]!.accounts.find((a) => a.id === 'cash')!).toBe(false);
  });
});

describe('entity codes and GL numbers', () => {
  const zapEx = () => fromFile(EXAMPLES.find((x) => x.id === 'fbo')!.build());
  const optionText = (label: string) =>
    [...(screen.getByLabelText(label) as HTMLSelectElement).selectedOptions].map((o) => o.text);

  it('hidden until the one Sandbox-wide switch is on; then shown in every view, and saved in the link', () => {
    mount('journal', zapEx());
    const toggle = screen.getByRole('checkbox', { name: 'Codes & GL numbers' }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(optionText('Entry 1 line 1 account')).toEqual(['Cash: FBO Account']);
    expect(screen.queryByLabelText('Entity code')).toBeNull();

    fireEvent.click(toggle);
    // Journal: "1020 Cash: FBO Account"; the entity tabs carry their codes; the code is editable.
    expect(optionText('Entry 1 line 1 account')).toEqual(['1020 Cash: FBO Account']);
    expect(
      within(screen.getByRole('tablist', { name: 'Entities' }))
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['1000 Zap', '2000 First Example Bank', '3000 Bob’s Bank']);
    expect((screen.getByLabelText('Entity code') as HTMLInputElement).value).toBe('1000');
    // The Accounts panel has a GL number column; "By number" joins the account-order choices.
    expect(
      (screen.getByLabelText('GL number of Cash: FBO Account') as HTMLInputElement).value,
    ).toBe('1020');
    expect(screen.getByRole('button', { name: 'By number' })).toBeTruthy();
    flush();
    expect(urlState()!.showCodes).toBe(true);

    // A number used twice in one entity is flagged, not blocked.
    fireEvent.change(screen.getByLabelText('GL number of Wallet: Bob'), {
      target: { value: '2010' },
    });
    expect(screen.getByLabelText('GL number of Wallet: Alice').className).toMatch(/is-dupe/);
  });

  it('the T-accounts and the chart of accounts show them too', () => {
    const s = zapEx();
    s.showCodes = true;
    mount('taccounts', s);
    expect(screen.getByRole('heading', { level: 2, name: '1000 Zap' })).toBeTruthy();
    expect(screen.getAllByText('1020 Cash: FBO Account').length).toBeGreaterThan(0);
    const chart = screen.getByRole('table', { name: /^Chart of accounts/ });
    expect(within(chart).getAllByRole('columnheader')[0]!.textContent).toBe('GL number');
  });
});

describe('opening balances', () => {
  it('read as a balance sheet: Assets, Liabilities, Equity with totals, and the A = L + E check', () => {
    mount('journal', bank()); // S1 "Deposit cash": You start with Cash $100 = Net Worth $100
    const sheet = screen.getByRole('table', { name: 'Opening balance sheet' });
    const rows = [...sheet.querySelectorAll('tr')].map((tr) =>
      [...tr.children]
        .map((c) => (c.querySelector('input') as HTMLInputElement | null)?.value ?? c.textContent)
        .join(' | '),
    );
    expect(rows).toEqual([
      'Assets',
      'Cash | 100',
      'Checking Account | ',
      'Total assets | $100',
      'Liabilities',
      'Loan Payable | ',
      'Total liabilities | $0',
      'Equity',
      'Net Worth | 100',
      'Revenue & expenses (usually 0 at the start)',
      'Interest Expense (expense) | ',
      'Total equity | $100',
      'Total liabilities + equity | $100',
      '✓ A = L + E',
    ]);
    // Out of balance: the foot says by how much.
    fireEvent.change(within(sheet).getByLabelText('Opening balance for Cash'), {
      target: { value: '120' },
    });
    expect(sheet.querySelector('tfoot')!.textContent).toMatch(/✗ A = L \+ E — off by \$20/);
  });
});

describe('Journal: all scenarios', () => {
  it('one entity, every scenario one after another — still editable, each in its own scenario', () => {
    mount('journal', bank());
    fireEvent.click(screen.getByRole('button', { name: 'All scenarios' }));
    const sections = screen.getAllByRole('region', { name: /^S\d / });
    expect(sections.map((s) => s.getAttribute('aria-label'))).toEqual([
      'S1 Deposit cash',
      'S2 Borrow, then pay interest',
      'S3 Repay the loan',
    ]);
    // Edit S2's first entry from here: it changes S2's books, not the current scenario's.
    fireEvent.change(within(sections[1]!).getByLabelText('Entry 1 description'), {
      target: { value: 'Borrow from the bank' },
    });
    flush();
    expect(urlBooks(1, 'you').rows[0]!.label).toBe('Borrow from the bank');
    expect(urlBooks(0, 'you').rows[0]!.label).toBe('Deposit cash');
    // A heading makes its scenario the current one.
    fireEvent.click(within(sections[2]!).getByRole('button', { name: /Repay the loan/ }));
    expect(parseHash(window.location.hash)).toMatchObject({ scenario: 2 });
    // Back to one scenario.
    fireEvent.click(screen.getByRole('button', { name: 'This scenario' }));
    expect(screen.queryAllByRole('region', { name: /^S\d / })).toHaveLength(0);
  });
});

describe('T-accounts view (the ledger)', () => {
  it('lists the entries above the T’s, one per line, as the key to their (n)', () => {
    mountLoan('taccounts');
    const you = screen.getByRole('region', { name: 'You’s ledger' });
    const items = within(within(you).getByRole('list', { name: 'Entries' })).getAllByRole(
      'listitem',
    );
    expect(items.map((li) => li.textContent)).toEqual([
      'E1 Borrow $500Dr Checking Account $500 · Cr Loan Payable $500',
      'E2 Pay $5 interestDr Interest Expense $5 · Cr Checking Account $5',
    ]);
    // Liabilities and equity share one flow, each labelled above its first T.
    expect(
      within(you.querySelector<HTMLElement>('.lv-ledger')!)
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['Assets', 'Liabilities', 'Equity']);
  });

  it('every entity side by side; a T only for accounts in use; entries numbered and linked to the Journal', () => {
    mountLoan('taccounts');
    expect(screen.queryByRole('tablist', { name: 'Entities' })).toBeNull();
    const you = screen.getByRole('region', { name: 'You’s ledger' });
    const ts = within(you).getAllByRole('group', { name: /T-account/ });
    // "You" has 5 accounts; only the 3 used in this scenario's entries get a T.
    expect(ts.map((t) => t.getAttribute('aria-label')!.split(',')[0])).toEqual([
      'Checking Account',
      'Loan Payable',
      'Interest Expense',
    ]);
    const checking = ts[0]!;
    expect(checking.getAttribute('aria-label')).toMatch(/balance \$495 debit/);
    const ref = within(checking).getByRole('link', { name: 'E2' });
    expect(parseHash(ref.getAttribute('href')!)).toMatchObject({
      view: 'journal',
      scenario: LOAN,
      entity: 0,
      at: 'entry-2',
    });
    expect(screen.getByRole('region', { name: 'First Example Bank’s ledger' })).toBeTruthy();
  });

  it('every T in an entity has the same rows: opening, one per entry, total (so row n is entry n everywhere)', () => {
    mountLoan('taccounts');
    const bankLedger = screen.getByRole('region', { name: 'First Example Bank’s ledger' });
    const rows = within(bankLedger)
      .getAllByRole('group', { name: /T-account/ })
      .map((t) =>
        [...t.querySelectorAll('.tacct__row')].map(
          (r) => r.textContent!.match(/\((\d)\)|Bal/)?.[0] ?? '',
        ),
      );
    // Opening row, entry 1, entry 2, total — in the same place in every T (blank where untouched).
    for (const r of rows) expect(r).toHaveLength(4);
    expect(rows.map((r) => r[0])).toContain('Bal');
    expect(rows.every((r) => r[1] === '' || r[1] === '(1)')).toBe(true);
    expect(rows.every((r) => r[2] === '' || r[2] === '(2)')).toBe(true);
  });

  it('balance sheets per entity', () => {
    mountLoan('taccounts');
    const you = screen.getByRole('region', { name: 'You’s ledger' });
    const box = within(you).getByRole('checkbox', {
      name: 'Show balance sheets',
    }) as HTMLInputElement;
    if (box.checked) fireEvent.click(box);
    expect(within(you).queryByText('After')).toBeNull();
    fireEvent.click(box);
    expect(within(you).getByText('After')).toBeTruthy();
  });
});

describe('Grid view', () => {
  it('one entity at a time, with the same entity tabs', () => {
    mountLoan('grid', 1);
    expect(
      within(screen.getByRole('tablist', { name: 'Entities' })).getByRole('tab', {
        selected: true,
      }).textContent,
    ).toBe('First Example Bank');
    expect(screen.getByRole('region', { name: /Spreadsheet/ })).toBeTruthy();
  });

  it('a contra type says what it needs first; the Description column resizes with ← →', () => {
    mount('grid', emptyState());
    const contra = screen.getByRole('option', { name: /^Contra-asset/ }) as HTMLOptionElement;
    expect(contra.disabled).toBe(true);
    expect(contra.textContent).toBe('Contra-asset (add an asset first)');
    const edge = screen.getByRole('separator', { name: 'Resize the Description column' });
    const region = screen.getByRole('region', { name: /Spreadsheet/ });
    fireEvent.keyDown(edge, { key: 'ArrowRight' }); // jsdom has no layout: from 0 → the 120px minimum
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(region.style.getPropertyValue('--sh-w2')).toBe('136px');
    fireEvent.doubleClick(edge);
    expect(region.style.getPropertyValue('--sh-w2')).toBe('');
  });

  it('starts with one blank entry that is saved only once you type in it', () => {
    const s = emptyState();
    s.entities[0]!.accounts = [{ id: 'cash', name: 'Cash', type: 'asset' }];
    mount('grid', s);
    expect(screen.getByLabelText('Entry 1 description')).toBeTruthy();
    // Untouched, it isn't in the books (or the link).
    fireEvent.change(screen.getByLabelText('Sandbox title'), { target: { value: 'T' } });
    flush();
    expect(urlBooks(0, 'you').rows).toEqual([]);
    // Typing an amount creates it.
    fireEvent.change(screen.getByLabelText('Entry 1 Cash debit'), { target: { value: '5' } });
    flush();
    expect(urlBooks(0, 'you').rows).toEqual([
      { id: 'r1', postings: [{ accountId: 'cash', side: 'dr', amount: 500 }] },
    ]);
    // "+ Add entry" adds entry 2 below it.
    fireEvent.click(screen.getByRole('button', { name: /Add entry/ }));
    expect(screen.getByLabelText('Entry 2 description')).toBeTruthy();
  });

  it('a cell made of two journal lines shows their total read-only, so it can’t merge them', () => {
    const s = bank();
    // Entry 1 borrows $500 into Checking: split it into two $250 debit lines (as the Journal allows).
    const ev = s.scenarios[LOAN]!.events[0]!;
    const lines = ev.lines.you!;
    const dr = lines.find((p) => p.side === 'dr')!;
    ev.lines.you = [
      { ...dr, amount: 25000n },
      { ...dr, amount: 25000n },
      ...lines.filter((p) => p !== dr),
    ];
    mount('grid', s, 0, LOAN);
    const cell = screen.getByLabelText(
      'Entry 1 Checking Account debit (2 lines; edit in the Journal)',
    ) as HTMLInputElement;
    expect(cell.readOnly).toBe(true);
    expect(cell.value).toBe('$500');
    // The other cells stay editable.
    expect(
      (screen.getByLabelText('Entry 1 Checking Account credit') as HTMLInputElement).readOnly,
    ).toBe(false);
  });
});

describe('the view switcher', () => {
  it('links every view to the same state and scenario', () => {
    mountLoan('journal');
    const nav = screen.getByRole('navigation', { name: 'Sandbox view' });
    const views = within(nav)
      .getAllByRole('link')
      .map((a) => parseHash(a.getAttribute('href')!));
    expect(views.map((v) => v.name === 'sandbox' && v.view)).toEqual([
      'journal',
      'taccounts',
      'grid',
    ]);
    expect(new Set(views.map((v) => v.name === 'sandbox' && v.data)).size).toBe(1);
    expect(views.every((v) => v.name === 'sandbox' && v.scenario === LOAN)).toBe(true);
    expect(within(nav).getByRole('link', { name: 'Journal' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });
});

describe('journal model', () => {
  const youInLoan = () => ({ ...booksOf(bank(), LOAN, 0), rows: [] });

  it('the column you type in makes a line a debit or a credit; persistable drops half-written lines', () => {
    let e = addEntry(youInLoan());
    e = setLineAccount(e, 0, 1, 'cash');
    e = setLineAmount(e, 0, 1, 1000n, 'cr');
    expect(e.rows[0]!.postings[1]).toMatchObject({
      side: 'cr',
      amount: 1000n,
      chosenType: 'asset',
    });
    // Typing under Dr instead makes it a debit; clearing the other column leaves it alone.
    e = setLineAmount(e, 0, 1, 500n, 'dr');
    expect(e.rows[0]!.postings[1]).toMatchObject({ side: 'dr', amount: 500n });
    e = setLineAmount(e, 0, 1, 0n, 'cr');
    expect(e.rows[0]!.postings[1]).toMatchObject({ side: 'dr', amount: 500n });
    e = setLineAmount(e, 0, 1, 500n, 'cr');
    e = setLineAmount(e, 0, 0, 700n); // an amount on a line with no account yet
    const s = persistable(withBooks(bank(), LOAN, 0, e));
    expect(s.scenarios[LOAN]!.events[0]!.lines.you).toEqual([
      { accountId: 'cash', side: 'cr', amount: '500' },
    ]);
  });

  it('one balance check everywhere: an untouched entry is not flagged; a line with no account never counts', () => {
    let e = addEntry(youInLoan());
    expect(entryCheck(e.rows[0]!)).toMatchObject({ started: false, balanced: false });
    expect(summarize(e).unbalancedRows).toEqual([]);
    e = setLineAccount(e, 0, 0, 'cash');
    e = setLineAmount(e, 0, 0, 300n);
    e = setLineAmount(e, 0, 1, 300n); // amount typed, but no account on the credit line
    expect(entryCheck(e.rows[0]!)).toMatchObject({
      dr: 300n,
      cr: 0n,
      missingAccount: 1,
      balanced: false,
    });
    expect(summarize(e).unbalancedRows).toEqual([1]);
    e = setLineAccount(e, 0, 1, 'loan-payable');
    expect(entryCheck(e.rows[0]!).balanced).toBe(true);
    expect(summarize(e).rowsBalanced).toBe(true);
  });
});

describe('pointing agents to the format', () => {
  it('a new, empty Sandbox says how to start — agents included; one with books doesn’t', () => {
    mount('journal', emptyState());
    const hint = screen.getByRole('group', { name: 'Start with an agent' });
    expect(within(hint).getByRole('link', { name: 'format guide' }).getAttribute('href')).toBe(
      'sandbox-format.md',
    );
    within(hint).getByRole('button', { name: 'Copy agent prompt' });
    cleanup();
    mount('journal', bank());
    expect(screen.queryByRole('group', { name: 'Start with an agent' })).toBeNull();
  });
});

describe('account scale (decimal places)', () => {
  /** Cash at scale 2 (cents) and Fees at scale 4. */
  const scaled = () => {
    const s = emptyState();
    s.entities[0]!.accounts = [
      { id: 'cash', name: 'Cash', type: 'asset', scale: 2 },
      { id: 'fees', name: 'Fees', type: 'revenue', scale: 4 },
    ];
    return s;
  };

  it('amounts are typed up to the account’s decimals; 1.23 Dr balances 1.2300 Cr; the link keeps each at its scale', () => {
    mount('journal', scaled());
    fireEvent.change(screen.getByLabelText('Entry 1 line 1 account'), {
      target: { value: 'cash' },
    });
    const dr = screen.getByLabelText('Entry 1 line 1 debit') as HTMLInputElement;
    fireEvent.focus(dr);
    fireEvent.change(dr, { target: { value: '1.234' } }); // Cash takes 2 decimals: rejected
    fireEvent.change(dr, { target: { value: '1.23' } });
    fireEvent.change(screen.getByLabelText('Entry 1 line 2 account'), {
      target: { value: 'fees' },
    });
    fireEvent.change(screen.getByLabelText('Entry 1 line 2 credit'), {
      target: { value: '1.2300' },
    });
    // Balanced across scales: no ✗.
    expect(document.querySelector('.jx-status')).toBeNull();
    flush();
    expect(urlState()!.scenarios[0]!.events[0]!.lines.you).toEqual([
      { accountId: 'cash', side: 'dr', amount: '123' },
      { accountId: 'fees', side: 'cr', amount: '12300' },
    ]);
    fireEvent.blur(screen.getByLabelText('Entry 1 line 2 credit'));
    expect(screen.getByLabelText<HTMLInputElement>('Entry 1 line 2 credit').value).toBe('$1.2300');
  });

  it('scale 18 is exact: typed to the last digit, balanced, saved as digits, and marked with a chip', () => {
    const s = emptyState();
    s.entities[0]!.accounts = [
      { id: 'cash', name: 'Cash', type: 'asset', scale: 2 },
      { id: 'eth', name: 'ETH', type: 'asset', scale: 18 },
      { id: 'staking', name: 'Staking Rewards', type: 'revenue', scale: 18 },
    ];
    mount('journal', s);
    fireEvent.change(screen.getByLabelText('Entry 1 line 1 account'), { target: { value: 'eth' } });
    fireEvent.change(screen.getByLabelText('Entry 1 line 1 debit'), {
      target: { value: '1.000000000000000001' },
    });
    fireEvent.change(screen.getByLabelText('Entry 1 line 2 account'), {
      target: { value: 'staking' },
    });
    fireEvent.change(screen.getByLabelText('Entry 1 line 2 credit'), {
      target: { value: '1.000000000000000001' },
    });
    expect(document.querySelector('.jx-status')).toBeNull(); // balanced, exactly
    flush();
    expect(urlState()!.scenarios[0]!.events[0]!.lines.you!.map((p) => p.amount)).toEqual([
      '1000000000000000001',
      '1000000000000000001',
    ]);
    // A tiny chip beside accounts that aren't cents.
    const line = screen.getByLabelText('Entry 1 line 1 account').closest('td')!;
    expect(line.querySelector('.sbx-scale-chip')!.textContent).toBe('×10⁻¹⁸');
    const chart = screen.getByRole('table', { name: /^Chart of accounts/ });
    expect(
      within(chart).getByRole('rowheader', { name: /^Cash/ }).querySelector('.sbx-scale-chip'),
    ).toBeNull();
    // The scale field takes a number up to 18.
    fireEvent.click(screen.getByText(/^Accounts \(/));
    const scale = screen.getByLabelText<HTMLInputElement>('New account scale (decimal places)');
    fireEvent.change(scale, { target: { value: '30' } });
    expect(scale.value).toBe('18');
  });

  it('the scale is chosen when an account is created (default 2), shown in Accounts, and fixed', () => {
    mount('journal', scaled());
    fireEvent.click(screen.getByText(/^Accounts \(/));
    fireEvent.change(screen.getByPlaceholderText('New account name'), {
      target: { value: 'Units' },
    });
    fireEvent.change(screen.getByLabelText('New account scale (decimal places)'), {
      target: { value: '0' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }));
    flush();
    const accts = urlState()!.entities[0]!.accounts;
    expect(accts.map((a) => [a.id, a.scale])).toEqual([
      ['cash', 2],
      ['fees', 4],
      ['units', 0],
    ]);
    const fees = screen.getByLabelText('Name of Fees').closest('tr')!;
    expect(fees.querySelector('.sbx-scale')!.textContent).toBe('4');
  });
});

describe('account names are unique within an entity', () => {
  it('adding one that exists (any case) is blocked, with the reason', () => {
    mount('journal', bank()); // You: Cash, Checking Account, …
    fireEvent.click(screen.getByText(/^Accounts \(/));
    const name = screen.getByPlaceholderText('New account name');
    fireEvent.change(name, { target: { value: ' cash ' } });
    expect(screen.getByText('Already an account: Cash')).toBeTruthy();
    const add = screen.getByRole('button', { name: 'Add account' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(name, { target: { value: 'Cash Drawer' } });
    expect(screen.queryByText(/Already an account/)).toBeNull();
    expect(add.disabled).toBe(false);
  });

  it('renaming to a taken name is flagged and not saved; leaving the field restores the name', () => {
    mount('journal', bank());
    fireEvent.click(screen.getByText(/^Accounts \(/));
    const field = screen.getByLabelText<HTMLInputElement>('Name of Checking Account');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'CASH' } });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Already an account: Cash')).toBeTruthy();
    fireEvent.blur(field);
    flush();
    expect(field.value).toBe('Checking Account');
    expect(screen.queryByText(/Already an account/)).toBeNull();
    expect(urlState()).toBeNull(); // nothing was saved, so the link wasn't rewritten
  });

  it('another entity may use the same name', () => {
    mount('journal', bank(), 1); // the bank
    fireEvent.click(screen.getByText(/^Accounts \(/));
    fireEvent.change(screen.getByPlaceholderText('New account name'), {
      target: { value: 'Cash' },
    });
    expect(screen.queryByText(/Already an account/)).toBeNull();
  });
});
