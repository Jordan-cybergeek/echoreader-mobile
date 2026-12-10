import { PRICING_PLANS } from "../data";
import { Reveal } from "./Reveal";

export function Pricing() {
  return (
    <section className="pricing" id="pricing">
      <div className="pricing__glow" aria-hidden="true" />

      <div className="container">
        <Reveal className="pricing__head">
          <span className="eyebrow">Pricing</span>
          <h2>
            Three ways to <span className="grad-text">read and listen.</span>
          </h2>
          <p className="lede">
            Start free and stay free for as long as you like. Upgrade to Plus or Pro when you want
            more AI reading help, more premium voices and more listening time.
          </p>
        </Reveal>

        <div className="pricing__grid">
          {PRICING_PLANS.map((plan, i) => (
            <Reveal
              key={plan.name}
              delay={90 + i * 80}
              className={`price-card price-card--${plan.variant}`}
            >
              <div className="price-card__head">
                <span className="price-card__name">{plan.name}</span>
                {plan.badge && <span className="price-card__badge">{plan.badge}</span>}
              </div>
              <span className="price-card__audience">{plan.audience}</span>

              <div className="price-card__price">
                <span className="price-card__amount">{plan.price}</span>
              </div>

              <ul>
                {plan.features.map((feature) => (
                  <li key={feature}>
                    <i aria-hidden="true" />
                    {feature}
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </div>

        <Reveal className="pricing__foot">
          <a className="btn btn--primary" href="#download">
            Get started
          </a>
          <p className="pricing__fine">
            EchoReader is in development. Prices are shown for launch and subscriptions will be
            billed through the App Store and Google Play.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
