import { useState } from 'react';

/** Tags are short labels for discussion ("GL Acct", "review"…), any number per account, used as people see fit. */
const MAX = 10;
/** A tag as shown: its first 10 characters, then "…" when longer (the whole tag is the tooltip). */
export const shortTag = (t: string) => (t.length > MAX ? `${t.slice(0, MAX)}…` : t);

/** An account's tags as small chips, beside its name in every view. */
export function TagChips({ tags }: { tags?: string[] }) {
  if (!tags?.length) return null;
  return (
    <span className="sbx-tags" aria-label={`Tags: ${tags.join(', ')}`}>
      {tags.map((t) => (
        <span key={t} className="sbx-tag" title={t} aria-hidden="true">
          {shortTag(t)}
        </span>
      ))}
    </span>
  );
}

/** Edit tags as comma-separated text: "GL Acct, review". Saved as you type; tidied (trimmed, no repeats) on save. */
export function TagsInput({
  tags,
  onTags,
  label,
  className,
  placeholder = 'tags, comma-separated',
  autoFocus,
  onDone,
}: {
  tags?: string[];
  onTags(tags: string[]): void;
  label: string;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Editing finished (blur, Enter or Escape). */
  onDone?(): void;
}) {
  // Keep the text being typed (a trailing ", " included) until the field loses focus.
  const [draft, setDraft] = useState<string | null>(null);
  const text = (tags ?? []).join(', ');
  return (
    <input
      className={className}
      aria-label={label}
      placeholder={placeholder}
      value={draft ?? text}
      autoFocus={autoFocus}
      onFocus={() => setDraft(text)}
      onBlur={() => {
        setDraft(null);
        onDone?.();
      }}
      onKeyDown={(e) => {
        if (onDone && (e.key === 'Enter' || e.key === 'Escape')) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        onTags(e.target.value.split(','));
      }}
    />
  );
}

/**
 * Tags shown as chips, edited in place: click (or Enter) to type them as comma-separated text; leaving the field
 * shows the chips again. One place for an account's tags (the Grid's Tags row).
 */
export function TagsField({
  tags,
  onTags,
  label,
  className,
}: {
  tags?: string[];
  onTags(tags: string[]): void;
  label: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <TagsInput
        className={className}
        label={label}
        placeholder="tags, comma-separated"
        tags={tags}
        onTags={onTags}
        autoFocus
        onDone={() => setEditing(false)}
      />
    );
  return (
    <button
      type="button"
      className="sbx-tags-field"
      aria-label={`${label}: ${tags?.length ? tags.join(', ') : 'none'} — edit`}
      title="Click to edit the tags (comma-separated)"
      onClick={() => setEditing(true)}
    >
      {tags?.length ? <TagChips tags={tags} /> : <span className="sbx-tags-empty">tags</span>}
    </button>
  );
}
