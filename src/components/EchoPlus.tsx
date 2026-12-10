import { ECHOPLUS_POINTS } from "../data";
import { Screen } from "../screens/AppScreens";
import { PhoneFrame } from "./PhoneFrame";
import { Reveal } from "./Reveal";

export function EchoPlus() {
  return (
    <section className="plus" id="echoplus">
      <div className="plus__aura" aria-hidden="true">
        <span />
        <span />
      </div>

      <div className="container plus__in">
        <div className="plus__copy">
          <Reveal>
            <span className="eyebrow eyebrow--plus">
              <i aria-hidden="true" />
              EchoPlus
            </span>
            <h2 className="plus__title">
              More than a voice.
              <br />
              <span className="grad-text">A personality.</span>
            </h2>
            <p className="lede">
              Choose from distinct male and female voices with Echo, then step further with EchoPlus
              — exclusive voice personalities with richer expression, pace and tone. Every
              personality gives the same book a different atmosphere.
            </p>
          </Reveal>

          <div className="plus__cards">
            {ECHOPLUS_POINTS.map((point, i) => (
              <Reveal key={point.label} delay={120 + i * 90} className={`plan-card plan-card--${point.variant}`}>
                <div className="plan-card__head">
                  <span className="plan-card__label">{point.label}</span>
                  {point.variant === "plus" && <span className="plan-card__tag">Premium</span>}
                </div>
                <ul>
                  {point.items.map((item) => (
                    <li key={item}>
                      <i aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </Reveal>
            ))}
          </div>

          <p className="plus__fine">
            Included in <a className="plus__fine-link" href="#pricing">EchoReader Plus</a> — see all
            plans and pricing.
          </p>
        </div>

        <div className="plus__visual">
          <span className="plus__visual-glow" aria-hidden="true" />
          <Reveal delay={100}>
            <PhoneFrame className="phone--plus" caption="EchoReader library screens">
              <Screen id="voices" />
            </PhoneFrame>
          </Reveal>
          <div className="plus__badge" aria-hidden="true">
            <span className="plus__badge-k">EchoPlus</span>
            <strong>Exclusive personalities</strong>
          </div>
        </div>
      </div>
    </section>
  );
}
