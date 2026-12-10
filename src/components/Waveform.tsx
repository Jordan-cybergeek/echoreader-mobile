/**
 * Decorative animated waveform. Pure CSS transforms so it stays cheap,
 * and it is disabled under prefers-reduced-motion.
 */
export function Waveform({
  bars = 64,
  className = "",
}: {
  bars?: number;
  className?: string;
}) {
  return (
    <div className={`waveform ${className}`} aria-hidden="true">
      {Array.from({ length: bars }).map((_, i) => {
        const wave =
          Math.abs(Math.sin(i * 0.35) * 0.55) +
          Math.abs(Math.sin(i * 0.13 + 1.2) * 0.3) +
          Math.abs(Math.cos(i * 0.71) * 0.15);
        return (
          <span
            key={i}
            style={{
              height: `${Math.max(8, wave * 100).toFixed(1)}%`,
              animationDelay: `${(i % 12) * 120}ms`,
              animationDuration: `${2400 + (i % 7) * 260}ms`,
            }}
          />
        );
      })}
    </div>
  );
}
