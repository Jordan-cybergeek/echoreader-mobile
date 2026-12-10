import { useEffect, useState } from "react";
import { FOOTER_LINKS, SOCIAL_LINKS, type SocialLink } from "../data";
import { Logo } from "./Logo";

type Legal = "Privacy Policy" | "Terms and Conditions";

const CONTACT_EMAIL = "info@echoreadermobile.co.za";

export function Footer() {
  const [legal, setLegal] = useState<Legal | null>(null);

  useEffect(() => {
    if (!legal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLegal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [legal]);

  return (
    <footer className="footer">
      <div className="container footer__in">
        <div className="footer__brand">
          <Logo />
          <p>
            EchoReader turns the books you already own into a personal listening experience —
            narrated by voices you choose.
          </p>
          <div className="footer__social" aria-hidden="true">
            <span>
              <WaveformMini />
            </span>
            Every book has a voice.
          </div>
        </div>

        <nav className="footer__col" aria-label="Footer">
          <h3>Explore</h3>
          {FOOTER_LINKS.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="footer__col">
          <h3>Legal</h3>
          <button type="button" className="footer__link" onClick={() => setLegal("Privacy Policy")}>
            Privacy Policy
          </button>
          <button
            type="button"
            className="footer__link"
            onClick={() => setLegal("Terms and Conditions")}
          >
            Terms and Conditions
          </button>
        </div>

        <div className="footer__col">
          <h3>Contact</h3>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          <ul className="footer__socials">
            {SOCIAL_LINKS.map((link) => (
              <li key={link.icon}>
                <a href={link.href} target="_blank" rel="noreferrer">
                  <SocialIcon icon={link.icon} />
                  <span>{link.label}</span>
                </a>
              </li>
            ))}
          </ul>
          <span>Support &amp; press</span>
          <span className="footer__soon">App Store &amp; Google Play — coming soon</span>
        </div>
      </div>

      <div className="container footer__bottom">
        <span>© {new Date().getFullYear()} EchoReader. All rights reserved.</span>
        <span>Designed for people who listen.</span>
      </div>

      {legal && (
        <div className="modal" role="presentation" onClick={() => setLegal(null)}>
          <div
            className="modal__card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="legal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="eyebrow">{legal}</span>
            <h2 id="legal-title">{legal}</h2>
            <p>
              Our full {legal.toLowerCase()} is being finalised and will be published here before
              EchoReader launches. For anything you need in the meantime, write to{" "}
              <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => setLegal(null)}>
              Close
            </button>
          </div>
        </div>
      )}
    </footer>
  );
}

function SocialIcon({ icon }: { icon: SocialLink["icon"] }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {icon === "instagram" && (
        <path d="M12 2c-2.7 0-3.05.01-4.12.06-1.06.05-1.79.22-2.42.46a4.9 4.9 0 0 0-1.77 1.15A4.9 4.9 0 0 0 2.54 5.4c-.24.63-.41 1.36-.46 2.42C2.03 8.9 2 9.25 2 12s.01 3.05.06 4.12c.05 1.06.22 1.79.46 2.42a4.9 4.9 0 0 0 1.15 1.77 4.9 4.9 0 0 0 1.77 1.15c.63.24 1.36.41 2.42.46 1.07.05 1.42.06 4.12.06s3.05-.01 4.12-.06c1.06-.05 1.79-.22 2.42-.46a4.9 4.9 0 0 0 1.77-1.15 4.9 4.9 0 0 0 1.15-1.77c.24-.63.41-1.36.46-2.42.05-1.07.06-1.42.06-4.12s-.01-3.05-.06-4.12c-.05-1.06-.22-1.79-.46-2.42a4.9 4.9 0 0 0-1.15-1.77 4.9 4.9 0 0 0-1.77-1.15c-.63-.24-1.36-.41-2.42-.46C15.05 2.01 14.7 2 12 2Zm0 1.8c2.67 0 2.99.01 4.04.06.97.04 1.5.21 1.86.35.46.18.8.4 1.15.74.35.35.56.69.74 1.15.14.36.31.89.35 1.86.05 1.05.06 1.37.06 4.04s-.01 2.99-.06 4.04c-.04.97-.21 1.5-.35 1.86-.18.46-.4.8-.74 1.15-.35.35-.69.56-1.15.74-.36.14-.89.31-1.86.35-1.05.05-1.37.06-4.04.06s-2.99-.01-4.04-.06c-.97-.04-1.5-.21-1.86-.35a3.1 3.1 0 0 1-1.15-.74 3.1 3.1 0 0 1-.74-1.15c-.14-.36-.31-.89-.35-1.86C3.81 14.99 3.8 14.67 3.8 12s.01-2.99.06-4.04c.04-.97.21-1.5.35-1.86.18-.46.4-.8.74-1.15.35-.35.69-.56 1.15-.74.36-.14.89-.31 1.86-.35C9.01 3.81 9.33 3.8 12 3.8Zm0 3.06a5.14 5.14 0 1 0 0 10.28 5.14 5.14 0 0 0 0-10.28Zm0 8.48a3.34 3.34 0 1 1 0-6.68 3.34 3.34 0 0 1 0 6.68Zm6.54-8.68a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0Z" />
      )}
      {icon === "tiktok" && (
        <path d="M12.53 2h2.9c.1 1.31.6 2.52 1.5 3.44.9.91 2.14 1.5 3.5 1.62v2.94c-1.3-.04-2.53-.36-3.62-.92-.4-.21-.78-.46-1.13-.75v6.14a5.86 5.86 0 0 1-1.65 4.06 5.63 5.63 0 0 1-4.1 1.63 5.6 5.6 0 0 1-4.02-1.68 5.7 5.7 0 0 1-1.62-4.06 5.72 5.72 0 0 1 1.9-4.24 5.68 5.68 0 0 1 4.15-1.44v3.05a2.7 2.7 0 0 0-2.13.5 2.72 2.72 0 0 0-1.02 2.14c.02 1.4 1.18 2.53 2.6 2.53a2.6 2.6 0 0 0 2.35-1.6c.1-.24.14-.5.14-.75V2Z" />
      )}
      {icon === "facebook" && (
        <path d="M12 2a10 10 0 0 0-1.56 19.88v-6.9H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.77-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.45 2.98h-2.33v6.9A10 10 0 0 0 12 2Z" />
      )}
    </svg>
  );
}

function WaveformMini() {
  return (
    <span className="waveform-mini" aria-hidden="true">
      {[40, 80, 55, 100, 45].map((h, i) => (
        <i key={i} style={{ height: `${h}%` }} />
      ))}
    </span>
  );
}
