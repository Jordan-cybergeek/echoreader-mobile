import { Screen } from "../screens/AppScreens";
import { PhoneFrame } from "./PhoneFrame";
import { StoreButtons } from "./StoreButtons";
import { Waveform } from "./Waveform";
import { Logo } from "./Logo";

export function Hero() {
  return (
    <section className="hero" id="top">
      <div className="hero__bg" aria-hidden="true">
        <span className="orb orb--purple" />
        <span className="orb orb--cyan" />
        <Waveform className="hero__wave" bars={72} />
        <span className="grid-lines" />
      </div>

      <div className="container hero__in">
        <div className="hero__copy">
          <p className="hero__quote">“sit back and let Echo read”</p>
          <span className="pill">
            <i aria-hidden="true" />
            AI narration for the books you own
          </span>
          <h1 className="hero__title">
            Every book
            <br />
            <span className="grad-text">has a voice.</span>
          </h1>
          <p className="hero__lede">
            Your favourite books, brought to life. Upload your own library, choose your voice and
            discover a completely new way to listen.
          </p>

          <StoreButtons />

          <div className="hero__foot">
            <span className="hero__note">Coming soon to iOS and Android</span>
            <span className="hero__dot" aria-hidden="true" />
            <span className="hero__note">Built for readers, designed for listeners</span>
          </div>
        </div>

        <div className="hero__visual">
          <span className="hero__visual-glow" aria-hidden="true" />
          <PhoneFrame className="phone--hero" caption="EchoReader home screen">
            <Screen id="home" />
          </PhoneFrame>

          <div className="float float--a" aria-hidden="true">
            <div className="float__cover" />
            <div className="float__b">
              <span>Continue listening</span>
              <strong>Quiet Machines</strong>
              <div className="mini-bar">
                <i />
              </div>
            </div>
            <span className="float__play" />
          </div>

          <div className="float float--b" aria-hidden="true">
            <span className="float__wave">
              {[30, 64, 92, 48, 72, 36].map((h, i) => (
                <i key={i} style={{ height: `${h}%` }} />
              ))}
            </span>
            <div className="float__b">
              <span>Voice</span>
              <strong>Maya</strong>
            </div>
          </div>
        </div>
      </div>

      <div className="container hero__brandline">
        <Logo className="logo--hero" />
        <span className="hero__brandline-t">Personal libraries. Expressive voices. One quiet place to listen.</span>
        <a className="hero__scroll" href="#features">
          <span>Scroll to explore</span>
          <i aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
