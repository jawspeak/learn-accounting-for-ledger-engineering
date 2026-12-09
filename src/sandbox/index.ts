/**
 * The Sandbox — a self-contained double-entry workbench: entities (each with its own chart of accounts), scenarios
 * (each with its own story, entries and opening balances), and three views of a scenario's books (Journal,
 * T-accounts, Grid). This file is its public API; nothing outside `src/sandbox/` should import from deeper
 * paths, and nothing inside depends on the course app (both are enforced by lint — see eslint.config.js).
 *
 *   <Sandbox state={s} onChange={setS} view="journal" scenario={0} entity={0} onScenarioSelect={…}
 *            onEntitySelect={…} linkTo={…} />
 *
 * The state (`SandboxState`, `v: 3`) is entities with their accounts, and scenarios of events booked in each
 * entity; in memory its amounts are bigints at one scale. The host decides where it lives (a URL, storage, a
 * backend): `persistable` turns it into a `SandboxFile` (plain JSON, each amount at its account's scale) and
 * `fromFile` back. Export / Import move it as a .json file.
 */
export { Sandbox } from './Sandbox';
export type { SandboxExample, SandboxProps } from './Sandbox';
export type { SandboxNav, SandboxTarget, SandboxView } from './nav';
export { emptyState, persistable, stateFromBooks, type FileBooks } from './model';
export { checkSandbox, exportFileName, parseSandboxFile } from './fileFormat';
export { fromFile } from './money';
export type {
  EntityBooks,
  SandboxEntity,
  SandboxFile,
  SandboxScenario,
  SandboxState,
} from '@contracts';
