import type { PortfolioData } from "../../types";
import { w8benValidity } from "../../data/taxCalculator";
import { formatDate } from "../../utils/dates";

interface W8benValidityNoteProps {
  portfolio: PortfolioData;
  className?: string;
  /** Class for the dates; expired ones are always shown in the loss colour. */
  emphasisClassName?: string;
}

/** The W-8BEN validity rule and when each form on file runs out. */
export default function W8benValidityNote({
  portfolio,
  className = "text-xs text-muted",
  emphasisClassName = "text-white",
}: W8benValidityNoteProps) {
  const forms = w8benValidity(portfolio);
  if (forms.length === 0) return null;
  const many = forms.length > 1;
  return (
    <p className={className}>
      A W-8BEN stays in effect until 31 December of the third year after the
      year it was signed (one signed in 2026 lasts until 31 Dec 2029).{" "}
      {forms.map((f, i) => {
        const status = f.expired ? "expired" : "valid until";
        return (
          <span key={f.label}>
            {i === 0
              ? status[0]!.toUpperCase() + status.slice(1)
              : `, ${status}`}{" "}
            <span
              className={`font-medium ${f.expired ? "text-loss" : emphasisClassName}`}
            >
              {formatDate(f.validUntil)}
            </span>
            {many && ` (${f.label})`}
          </span>
        );
      })}
      {forms.some((f) => f.expired) && ": file a new one with the broker"}.
    </p>
  );
}
