const ALL = "__all__";

interface SectorSelectProps {
  sectors: readonly string[];
  /** The picked sector, or undefined for all. */
  value: string | undefined;
  onChange: (sector: string | undefined) => void;
  className?: string;
}

/** Filter by sector: "All Sectors" or one of `sectors`. */
export default function SectorSelect({
  sectors,
  value,
  onChange,
  className = "bg-card border border-white/10 text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500",
}: SectorSelectProps) {
  return (
    <select
      aria-label="Filter by sector"
      value={value ?? ALL}
      onChange={(e) =>
        onChange(e.target.value === ALL ? undefined : e.target.value)
      }
      className={className}
    >
      <option value={ALL}>All Sectors</option>
      {sectors.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}
