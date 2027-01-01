import { tick } from "@/lib/feel";
import { cn } from "@/lib/utils";

/** One choice out of a few, as in iOS: a plate slides under the chosen one. */
export function Segments({
  options,
  value,
  onChange,
  tabs,
  label,
  className,
}: {
  options: readonly (readonly [string, string])[];
  value: string;
  onChange: (value: string) => void;
  /** As tabs that switch a panel, instead of buttons that set something. */
  tabs?: boolean;
  label?: string;
  className?: string;
}) {
  const at = options.findIndex(([key]) => key === value);
  return (
    <div
      role={tabs ? "tablist" : undefined}
      aria-label={tabs ? label : undefined}
      className={cn("relative flex rounded-full bg-muted p-1", className)}
    >
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 rounded-full bg-card shadow-[var(--shadow-soft)] transition-[transform,opacity] duration-250 ease-out"
        style={{
          width: `calc((100% - 0.5rem) / ${options.length})`,
          transform: `translateX(${Math.max(at, 0) * 100}%)`,
          opacity: at < 0 ? 0 : 1,
        }}
      />
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role={tabs ? "tab" : undefined}
          aria-selected={tabs ? key === value : undefined}
          aria-pressed={tabs ? undefined : key === value}
          onClick={() => {
            if (key === value) return;
            tick();
            onChange(key);
          }}
          className={cn(
            "relative h-10 min-w-0 flex-1 truncate rounded-full px-2 text-[0.9375rem] font-medium transition-colors duration-150 before:absolute before:-inset-y-1 before:inset-x-0",
            key !== value && "text-muted-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
