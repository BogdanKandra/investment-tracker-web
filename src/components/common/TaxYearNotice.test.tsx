import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TaxYearNotice from "./TaxYearNotice";

vi.mock("../../data/bnrYearlyAverages.json", () => ({
  default: {
    "2026": {
      rates: { USD: 4.5, EUR: 5.2, DKK: 0.7 },
      days: 229,
      lastDate: "2026-11-27",
      complete: false,
      source: "test",
    },
  },
}));

describe("TaxYearNotice", () => {
  it("renders nothing when rates and averages are final", () => {
    const { container } = render(
      <TaxYearNotice year={2025} currencies={["$", "€", "RON"]} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("warns about a year-to-date BNR average", () => {
    render(<TaxYearNotice year={2026} currencies={["$", "RON"]} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "The 2026 BNR average for USD covers the year only through 2026-11-27"
    );
  });

  it("warns about unconfigured tax rates and a missing BNR average", () => {
    render(<TaxYearNotice year={2027} currencies={["€", "DKK"]} />);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent(
      "No 2027 tax rates configured; using 2026's rates."
    );
    expect(notice).toHaveTextContent(
      "No BNR 2027 average for EUR, DKK: today's rate is used"
    );
    expect(notice).toHaveTextContent("npm run update-bnr-rates 2027");
  });

  it("skips the tax-rate warning for sections that don't use the table", () => {
    render(
      <TaxYearNotice year={2027} currencies={["RON"]} usesTaxRates={false} />
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
