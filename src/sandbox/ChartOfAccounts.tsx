import { Fragment } from 'react';
import type { Account, SandboxState } from '@contracts';
import { orderedAccounts, scenarioNumber, usageByScenario } from './model';
import { SECTION_LABEL, sectionOf, typeLabel } from './EntityPanels';
import { entityLabel, useShowCodes } from './codes';
import { TagChips } from './tags';
import { ScaleChip } from './money';

const SECTIONS = ['assets', 'liabilities', 'equity', 'revenue', 'expenses'] as const;

/** A type the section heading doesn't already say (Assets, Liabilities, Equity, Revenue, Expenses). */
const plainType = (t: Account['type']) =>
  t === 'asset' || t === 'liability' || t === 'equity' || t === 'revenue' || t === 'expense';

/**
 * The chart of accounts as built so far, as one ruled table: every entity's accounts by section, with the label
 * set in the Grid, and how many lines each scenario posts to each account. The point of the Sandbox is to find
 * the accounts that model every scenario, so an account no scenario uses yet is marked "unused".
 */
export function ChartOfAccounts({ state, scenario }: { state: SandboxState; scenario: number }) {
  const names = state.scenarios.map((s, i) => s.title || `Scenario ${i + 1}`);
  const show = useShowCodes();
  const cols = 3 + names.length + (show ? 1 : 0);
  return (
    <div className="coa">
      <p className="note coa-legend">
        S1, S2… are the scenario tabs. <span aria-hidden="true">✓</span> = the scenario uses the
        account, in an entry or as an opening balance. “Used in” counts the scenarios.
      </p>
      <table className="coa-table">
        <caption className="sr-only">
          Chart of accounts: each entity’s accounts, and which scenarios use them
        </caption>
        <colgroup>
          {show && <col className="coa-c-gl" />}
          <col className="coa-c-name" />
          <col className="coa-c-label" />
          {names.map((_, i) => (
            <col key={i} className={`coa-c-sc${i === scenario ? ' is-current' : ''}`} />
          ))}
          <col className="coa-c-total" />
        </colgroup>
        <thead>
          <tr>
            {show && <th scope="col">GL number</th>}
            <th scope="col">Account</th>
            <th scope="col">Label</th>
            {names.map((n, i) => (
              <th
                key={i}
                scope="col"
                className={`coa-sc${i === scenario ? ' is-current' : ''}`}
                title={n}
              >
                <span aria-hidden="true">{scenarioNumber(i)}</span>
                <span className="sr-only">{n}</span>
              </th>
            ))}
            <th scope="col" className="coa-num">
              Used in
            </th>
          </tr>
        </thead>
        {state.entities.map((e) => {
          // Grouped by section (Assets, Liabilities…), each in the entity's order (Auto, by GL number, or Manual).
          const sectionRank = (t: Account['type']) => SECTIONS.indexOf(sectionOf(t));
          const accounts = orderedAccounts({ ...e, rows: [] })
            .map((a, i) => ({ a, i }))
            .sort((x, y) => sectionRank(x.a.type) - sectionRank(y.a.type) || x.i - y.i)
            .map((x) => x.a);
          const unused = accounts.filter((a) =>
            usageByScenario(state, e.id, a.id).every((x) => x === 0),
          ).length;
          return (
            <tbody key={e.id} aria-label={`${e.name || 'Entity'} chart of accounts`}>
              <tr className="coa-entity">
                <th scope="rowgroup" colSpan={cols}>
                  {entityLabel(e, show, 'Unnamed entity')}{' '}
                  <span className="note">
                    {accounts.length} account{accounts.length === 1 ? '' : 's'}
                    {unused ? ` · ${unused} unused` : ''}
                  </span>
                </th>
              </tr>
              {accounts.length === 0 && (
                <tr>
                  <td colSpan={cols} className="note">
                    No accounts yet.
                  </td>
                </tr>
              )}
              {accounts.map((a, i) => {
                const used = usageByScenario(state, e.id, a.id);
                const usedIn = used.filter((x) => x > 0).length;
                const section = sectionOf(a.type);
                const parent = a.contraOf && e.accounts.find((x) => x.id === a.contraOf);
                return (
                  <Fragment key={a.id}>
                    {(i === 0 || sectionOf(accounts[i - 1]!.type) !== section) && (
                      <tr className="coa-section">
                        <th scope="rowgroup" colSpan={cols}>
                          {SECTION_LABEL[section]}
                        </th>
                      </tr>
                    )}
                    <tr className="coa-row">
                      {show && <td className="coa-gl">{a.number ?? ''}</td>}
                      <th scope="row" title={a.description}>
                        {a.name}
                        {!plainType(a.type) && (
                          <span className="note">
                            {' '}
                            {typeLabel(a.type).toLowerCase()}
                            {parent ? ` of ${parent.name}` : ''}
                          </span>
                        )}
                        <TagChips tags={a.tags} />
                        <ScaleChip scale={a.scale} />
                      </th>
                      <td>{a.subtitle ?? ''}</td>
                      {used.map((x, si) => (
                        <td
                          key={si}
                          className={`coa-mark${si === scenario ? ' is-current' : ''}`}
                          title={x ? `Used in “${names[si]}”` : `Not used in “${names[si]}”`}
                        >
                          {x > 0 && (
                            <>
                              <span aria-hidden="true">✓</span>
                              <span className="sr-only">used in {names[si]}</span>
                            </>
                          )}
                        </td>
                      ))}
                      <td className={`coa-num${usedIn ? '' : ' coa-unused'}`}>
                        {usedIn ? `${usedIn} of ${names.length}` : 'unused'}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
