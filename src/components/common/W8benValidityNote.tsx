import type { PortfolioData } from "../../types";
import { w8benValidity, W8BEN_PRE_TREATY_RATE } from "../../data/taxCalculator";
import { formatDate } from "../../utils/dates";

interface W8benValidityNoteProps {
  portfolio: PortfolioData;
  className?: string;
  /** Class for the dates; expired ones are always shown in the loss colour. */
  emphasisClassName?: string;
}

const preTreatyPct = `${(W8BEN_PRE_TREATY_RATE * 100).toFixed(0)}%`;

/**
 * The W-8BEN validity rule, when each form on file runs out, and any past
 * stretch between an expiry and a renewal.
 */
export default function W8benValidityNote({
  portfolio,
  className = "text-xs text-muted",
  emphasisClassName = "text-white",
}: W8benValidityNoteProps) {
  const forms = w8benValidity(portfolio);
  if (forms.length === 0) return null;
  const many = forms.length > 1;
  const suffix = (label: string) => (many ? ` (${label})` : "");
  const gaps = forms.flatMap((f) =>
    f.gaps.map((g) => ({ ...g, label: f.label }))
  );
  const date = (d: Date, expired = false) => (
    <span
      className={`font-medium ${expired ? "text-loss" : emphasisClassName}`}
    >
      {formatDate(d)}
    </span>
  );
  return (
    <p className={className}>
      A W-8BEN stays in effect until 31 December of the third year after the
      year it was signed (one signed in 2026 lasts until 31 Dec 2029). US
      dividends paid while no form is in effect are taxed at {preTreatyPct}.{" "}
      {forms.map((f, i) => {
        const status = f.expired ? "expired" : "valid until";
        return (
          <span key={f.label}>
            {i === 0
              ? status[0]!.toUpperCase() + status.slice(1)
              : `, ${status}`}{" "}
            {date(f.validUntil, f.expired)}
            {suffix(f.label)}
          </span>
        );
      })}
      {forms.some((f) => f.expired) &&
        ": file a new one with the broker, then add it as a renewal"}
      .
      {gaps.map((g) => (
        <span key={`${g.label}-${g.from.getTime()}`}>
          {" "}
          No form in effect from {date(g.from)} to {date(g.to)}
          {suffix(g.label)}.
        </span>
      ))}
    </p>
  );
}
