import { Reveal } from "./Reveal";
import { StoreButtons } from "./StoreButtons";
import { Waveform } from "./Waveform";

export function Download() {
  return (
    <section className="download" id="download">
      <div className="container">
        <Reveal className="download__panel">
          <div className="download__bg" aria-hidden="true">
            <span className="download__orb" />
            <Waveform className="download__wave" bars={40} />
          </div>
          <span className="eyebrow">Launching soon</span>
          <h2>
            Your next listening
            <br />
            experience is waiting.
          </h2>
          <p className="lede">Discover a new way to experience the books you love.</p>
          <StoreButtons size="lg" />
          <p className="download__fine">
            EchoReader is in development. Store buttons will link to the App Store and Google Play
            as soon as the app is available.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
