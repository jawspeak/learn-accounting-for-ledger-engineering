/**
 * "Build a file with an agent": where the format is documented (published next to the app), and a prompt to paste
 * into an agent so it writes a file the Sandbox can import.
 */
const DOCS = [
  ['sandbox-format.md', 'Format guide'],
  ['sandbox.schema.json', 'JSON Schema'],
  ['sandbox-example.json', 'Example file'],
  ['llms.txt', 'llms.txt'],
] as const;

/** A doc's full URL, beside the app (works on any host or path the site is served from). */
export const docUrl = (f: string, href = window.location.href) =>
  new URL(f, href.split('#')[0]).href;

/** The prompt to paste into an agent: what to read, the rules that matter most, and how the file comes back. */
export function agentPrompt(href?: string): string {
  return [
    'Write a Sandbox file (JSON) for the double-entry Sandbox in "Accounting for Ledger Engineers".',
    `Read the format guide first: ${docUrl('sandbox-format.md', href)}`,
    `JSON Schema: ${docUrl('sandbox.schema.json', href)} · a complete example: ${docUrl('sandbox-example.json', href)}`,
    '',
    'What to model: <describe the entities (companies, banks, people) and what happens, step by step>',
    '',
    'Rules: "v": 3; every account has a "scale" (decimal places 0–18, usually 2) and every amount is an integer',
    'at it, written as a string of digits (scale 2: "100" = $1.00); each event is booked in every entity it',
    'touches, with debits = credits, or that entity is listed in the event\'s "none". Give me one .json file',
    'to open with ⋯ Sandbox menu → Import.',
  ].join('\n');
}

async function copyPrompt(onCopied: (ok: boolean) => void) {
  try {
    await navigator.clipboard.writeText(agentPrompt());
    onCopied(true);
  } catch {
    onCopied(false);
  }
}

/** In a new, empty Sandbox: the same pointer, without opening the menu. */
export function AgentHint({ onCopied }: { onCopied(ok: boolean): void }) {
  return (
    <p className="note sbx-agent-hint" role="group" aria-label="Start with an agent">
      Starting fresh? Load an example from the ⋯ menu, add accounts and entries — or have an agent
      build a model: point it to the{' '}
      <a href="sandbox-format.md" target="_blank" rel="noreferrer">
        format guide
      </a>{' '}
      (
      <a href="llms.txt" target="_blank" rel="noreferrer">
        llms.txt
      </a>
      ), then Import the file it writes.{' '}
      <button type="button" className="btn" onClick={() => void copyPrompt(onCopied)}>
        Copy agent prompt
      </button>
    </p>
  );
}

export function AgentHelp({ onCopied }: { onCopied(ok: boolean): void }) {
  return (
    <div className="sbx-menu-agents" role="group" aria-label="Build a file with an agent">
      <p className="sbx-menu-heading">Build a file with an agent</p>
      <p className="note">
        Point your agent to the format guide; it writes a .json file you Import.
      </p>
      <p className="sbx-menu-links">
        {DOCS.map(([f, label]) => (
          <a key={f} href={f} target="_blank" rel="noreferrer">
            {label}
          </a>
        ))}
      </p>
      <button
        type="button"
        className="btn"
        title="Copy a prompt that tells an agent where the format is documented"
        onClick={() => void copyPrompt(onCopied)}
      >
        Copy agent prompt
      </button>
    </div>
  );
}
