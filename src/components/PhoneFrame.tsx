import type { ReactNode } from "react";

/** Realistic phone shell. The screen content is supplied by the caller. */
export function PhoneFrame({
  children,
  className = "",
  caption,
}: {
  children: ReactNode;
  className?: string;
  caption?: string;
}) {
  return (
    <div className={`phone-wrap ${className}`}>
      <div className="phone">
        <span className="phone__glow" aria-hidden="true" />
        <span className="phone__halo" aria-hidden="true" />
        <div className="phone__body">
          <span className="phone__btn phone__btn--mute" aria-hidden="true" />
          <span className="phone__btn phone__btn--vol-up" aria-hidden="true" />
          <span className="phone__btn phone__btn--vol-down" aria-hidden="true" />
          <span className="phone__btn phone__btn--power" aria-hidden="true" />
          <div className="phone__screen">
            <span className="phone__island" aria-hidden="true" />
            <div className="phone__content">{children}</div>
            <span className="phone__sheen" aria-hidden="true" />
            <span className="phone__home" aria-hidden="true" />
          </div>
        </div>
      </div>
      {caption && <span className="phone__caption">{caption}</span>}
    </div>
  );
}
