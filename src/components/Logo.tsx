import { LOGO_SRC } from "../data";

/**
 * Renders the supplied original logo untouched when available.
 * Until it is supplied, a temporary wordmark stands in.
 */
export function Logo({ className = "" }: { className?: string }) {
  if (LOGO_SRC) {
    return (
      <span className={`logo ${className}`}>
        <img className="logo__img" src={LOGO_SRC} alt="EchoReader" />
      </span>
    );
  }

  return (
    <span className={`logo ${className}`} aria-label="EchoReader">
      <span className="logo__mark" aria-hidden="true">
        {[38, 70, 100, 62, 34].map((h, i) => (
          <i key={i} style={{ height: `${h}%` }} />
        ))}
      </span>
      <span className="logo__word" aria-hidden="true">
        Echo<em>Reader</em>
      </span>
    </span>
  );
}
