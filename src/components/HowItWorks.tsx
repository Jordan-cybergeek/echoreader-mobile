import { STEPS } from "../data";
import { Reveal } from "./Reveal";

const ICONS = [
  // upload
  <svg key="u" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
    <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
  </svg>,
  // voice
  <svg key="v" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4 10v4M8 6.5v11M12 3.5v17M16 7.5v9M20 10.5v3" />
  </svg>,
  // play
  <svg key="p" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9" />
    <path d="M10 8.6l5.4 3.4-5.4 3.4V8.6z" />
  </svg>,
];

export function HowItWorks() {
  return (
    <section className="steps" id="how">
      <div className="container">
        <Reveal className="steps__head">
          <span className="eyebrow">How it works</span>
          <h2>
            Three steps to a <span className="grad-text">new way of reading.</span>
          </h2>
          <p className="lede">
            No studio, no narration queue. Your library, your voice, your pace.
          </p>
        </Reveal>

        <div className="steps__grid">
          {STEPS.map((step, i) => (
            <Reveal key={step.n} delay={i * 120} className={`step step--${i + 1}`}>
              <span className="step__line" aria-hidden="true" />
              <div className="step__top">
                <span className="step__n">Step {step.n}</span>
                <span className="step__icon">{ICONS[i]}</span>
              </div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </Reveal>
          ))}

          <Reveal delay={80} className="steps__art">
            <img
              src="/assets/three-phones.webp"
              alt="Three EchoReader screens: the home screen, your book collection and reading progress."
              width={960}
              height={1119}
              loading="lazy"
              decoding="async"
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
}
