import { useState, type InputHTMLAttributes } from 'react';
import type { Money } from '@contracts';
import { centsToInput, formatDollars, parseDollars } from './model';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  cents: Money;
  /** `blank` is true when the field was emptied (vs. an explicit 0). */
  onCentsChange(cents: Money, blank: boolean): void;
  allowNegative?: boolean;
  /** Accept dollars and cents ("44.24"); otherwise whole dollars only (problems). */
  allowCents?: boolean;
  /** Show an explicit "0" instead of an empty field for a zero value. */
  showZero?: boolean;
  /** Read like money when not being edited ("$1,200.50"); the plain number appears on focus. */
  formatAtRest?: boolean;
  /** Parse and show amounts another way (the Sandbox: an account's decimal places); default dollars and cents. */
  codec?: AmountCodec;
};

export interface AmountCodec {
  toInput(amount: Money): string;
  format(amount: Money): string;
  parse(text: string, allowNegative?: boolean): Money | null;
}

/**
 * Dollar input that stores integer cents: whole dollars, or dollars and cents with `allowCents`. Other keystrokes
 * are rejected; the draft text is kept while editing so "-", "1,0" or "44." don't get reformatted under the cursor.
 */
export function AmountInput({
  cents,
  onCentsChange,
  allowNegative,
  allowCents,
  showZero,
  formatAtRest,
  codec,
  onFocus,
  onBlur,
  ...rest
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const toInput = codec?.toInput ?? centsToInput;
  const shown = showZero && cents === 0 ? '0' : toInput(cents);
  const atRest = formatAtRest && cents !== 0 ? (codec?.format ?? formatDollars)(cents) : shown;
  return (
    <input
      type="text"
      inputMode={allowNegative ? 'text' : allowCents || codec ? 'decimal' : 'numeric'}
      autoComplete="off"
      {...rest}
      value={draft ?? atRest}
      onFocus={(e) => {
        setDraft(shown);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
      onChange={(e) => {
        const parsed = codec
          ? codec.parse(e.target.value, allowNegative)
          : parseDollars(e.target.value, { allowNegative, allowCents });
        if (parsed === null) return;
        const blank = e.target.value.trim() === '';
        setDraft(e.target.value);
        if (parsed !== cents || blank !== (shown === '')) onCentsChange(parsed, blank);
      }}
    />
  );
}
