import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ScreenId } from "./data";
import "./styles.css";
import "./screens/screens.css";
import { PhoneFrame } from "./components/PhoneFrame";
import { Screen } from "./screens/AppScreens";
import "./screen-preview.css";

const SCREENS: { id: ScreenId; title: string; detail: string; description: string }[] = [
  { id: "home", title: "Home", detail: "Pick up your story", description: "A welcoming place to return to your books and find your next chapter." },
  { id: "library", title: "Library", detail: "A shelf of your own", description: "Browse sample books, switch between shelves, and see your reading progress at a glance." },
  { id: "discover", title: "Discover", detail: "Follow your curiosity", description: "Choose a mood or search the example collection to find something that feels right." },
  { id: "player", title: "Player", detail: "Settle into a chapter", description: "Explore the listening layout, with clear chapter timing, voice details, and what comes next." },
  { id: "plan", title: "Reading plan", detail: "Build a little rhythm", description: "A clear view of an example listening goal, weekly activity, and completed books." },
  { id: "voices", title: "Voices", detail: "Find your favourite", description: "Try selecting the included example voices and see how premium choices are presented." },
];

function ScreenPreview() {
  const [active, setActive] = useState<ScreenId>("home");
  const [mode, setMode] = useState<"auto" | "preview">("preview");
  const index = SCREENS.findIndex((screen) => screen.id === active);
  const selected = SCREENS[index];

  return (
    <div className="preview-studio">
      <a className="skip-link" href="#preview-content">Skip to previews</a>
      <header className="preview-studio__header">
        <a className="preview-studio__brand" href="/" aria-label="EchoReader website">
          <img src="/assets/logo.webp" alt="" width="36" height="36" />
          EchoReader
        </a>
        <span className="preview-studio__tag">Screen previews</span>
        <a className="preview-studio__back" href="/">Back to website <span aria-hidden="true">↗</span></a>
      </header>

      <main id="preview-content" className="preview-studio__main">
        <section className="preview-studio__intro" aria-labelledby="preview-heading">
          <span className="preview-studio__eyebrow"><i aria-hidden="true" /> Your books. Your pace.</span>
          <h1 id="preview-heading">Made for<br /><span>one more chapter.</span></h1>
          <p className="preview-studio__lede">A quieter way to read and listen. Take a look around the six EchoReader screen designs.</p>

          <div className="preview-studio__screens" role="group" aria-label="Choose a screen">
            {SCREENS.map((screen, i) => (
              <button key={screen.id} type="button" aria-pressed={active === screen.id} onClick={() => setActive(screen.id)}>
                <span className="preview-studio__number">{String(i + 1).padStart(2, "0")}</span>
                <span><strong>{screen.title}</strong><small>{screen.detail}</small></span>
                <span className="preview-studio__arrow" aria-hidden="true">↗</span>
              </button>
            ))}
          </div>

          <div className="preview-studio__context" aria-live="polite">
            <span className="preview-studio__context-label">{selected.title}</span>
            <p>{selected.description}</p>
          </div>
          <p className="preview-studio__disclaimer">Design previews use example content. No account is needed, and no cloud narration is generated here.</p>
        </section>

        <section className="preview-studio__stage" aria-label={`${selected.title} screen preview`}>
          <div className="preview-studio__mode" role="group" aria-label="Preview source">
            <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>Explore design</button>
            <button type="button" aria-pressed={mode === "auto"} onClick={() => setMode("auto")}>App screenshot</button>
          </div>
          <div className="preview-studio__phone-wrap">
            <span className="preview-studio__orbit" aria-hidden="true" />
            <PhoneFrame className="preview-studio__phone">
              <Screen key={`${active}-${mode}`} id={active} mode={mode} onScreenChange={setActive} />
            </PhoneFrame>
          </div>
          <div className="preview-studio__caption">
            <span>{String(index + 1).padStart(2, "0")} <i aria-hidden="true">/</i> 06</span>
            <strong>{selected.title}</strong>
            <span className="preview-studio__caption-line" aria-hidden="true" />
            <span>EchoReader</span>
          </div>
        </section>
      </main>
      <footer className="preview-studio__footer">Sit back and let Echo read.</footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><ScreenPreview /></StrictMode>);
