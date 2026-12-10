import { useEffect, useRef, useState, type CSSProperties } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SCENES, SHOWCASE_SHOTS, type Scene } from "../data";
import { usePrefersReducedMotion } from "../lib/hooks";
import { Waveform } from "./Waveform";

const SCROLL_PER_SCENE = 0.95; // viewport heights of scroll per scene

/** The five in-hand photos are registered to identical phone positions, so the
 *  layers can be stacked and crossfaded without the handset ever moving. */
const SHOT_W = 771;
const SHOT_H = 1164;

function ShowcasePhone({ scenes, active }: { scenes: Scene[]; active: number }) {
  return (
    <div className="showcase-phone">
      {scenes.map((scene, i) => (
        <img
          key={scene.id}
          className={`showcase-phone__shot${i === active ? " is-active" : ""}`}
          src={SHOWCASE_SHOTS[scene.id]}
          alt={i === active ? `EchoReader ${scene.eyebrow} screen, held in hand` : ""}
          aria-hidden={i !== active}
          width={SHOT_W}
          height={SHOT_H}
          draggable={false}
          decoding="async"
        />
      ))}
    </div>
  );
}

function SceneCopy({ scene }: { scene: Scene }) {
  return (
    <>
      <span className="scene__eyebrow">
        <em>{scene.index}</em>
        {scene.eyebrow}
      </span>
      <h3>{scene.title}</h3>
      <p>{scene.body}</p>
      <ul className="chips">
        {scene.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
      {scene.note && (
        <div className="scene__note">
          <span className="scene__note-k">{scene.note.label}</span>
          <p>{scene.note.text}</p>
        </div>
      )}
    </>
  );
}

function SectionHead() {
  return (
    <header className="showcase__head">
      <span className="eyebrow">The experience</span>
      <h2>
        One app. <span className="grad-text">Every chapter.</span>
      </h2>
      <p>Scroll through the moments that make up a listening session.</p>
    </header>
  );
}

export function Showcase() {
  const reduced = usePrefersReducedMotion();
  const [active, setActive] = useState(0);
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);

  useEffect(() => {
    if (reduced) return;
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;

    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });

    const ctx = gsap.context(() => {
      triggerRef.current = ScrollTrigger.create({
        trigger: stage,
        start: "top top",
        end: () => `+=${window.innerHeight * SCENES.length * SCROLL_PER_SCENE}`,
        pin: stage,
        pinSpacing: true,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const next = Math.min(SCENES.length - 1, Math.floor(self.progress * SCENES.length));
          setActive((prev) => (prev === next ? prev : next));
        },
      });
    }, section);

    return () => {
      triggerRef.current = null;
      ctx.revert();
    };
  }, [reduced]);

  const goTo = (i: number) => {
    const st = triggerRef.current;
    if (!st) return;
    const p = (i + 0.5) / SCENES.length;
    window.scrollTo({
      top: st.start + (st.end - st.start) * p,
      behavior: "smooth",
    });
  };

  if (reduced) {
    return (
      <section className="showcase showcase--static" id="features">
        <div className="container">
          <SectionHead />
          <div className="static-scenes">
            {SCENES.map((scene) => (
              <article className="static-scene" key={scene.id}>
                <div className="static-scene__phone">
                  <ShowcasePhone scenes={[scene]} active={0} />
                </div>
                <div className="static-scene__copy">
                  <SceneCopy scene={scene} />
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="showcase" id="features" ref={sectionRef}>
      <div
        className="showcase__stage"
        ref={stageRef}
        style={{ "--scene-glow": SCENES[active].glow } as CSSProperties}
      >
        <div className="showcase__bg" aria-hidden="true">
          <span className="showcase__aura" />
          <Waveform className="showcase__wave" bars={48} />
          <span className="showcase__hair" />
        </div>

        <div className="container showcase__inner">
          <SectionHead />

          <div className="showcase__grid">
            <div className="showcase__copy">
              {SCENES.map((scene, i) => (
                <article
                  key={scene.id}
                  className={`scene${i === active ? " is-active" : ""}`}
                  aria-hidden={i !== active}
                >
                  <SceneCopy scene={scene} />
                </article>
              ))}
            </div>

            <div className="showcase__phone">
              <ShowcasePhone scenes={SCENES} active={active} />
              <span className="phone__caption">EchoReader app screens</span>
            </div>
          </div>

          <nav className="showcase__rail" aria-label="Feature scenes">
            {SCENES.map((scene, i) => (
              <button
                key={scene.id}
                type="button"
                className={i === active ? "is-on" : ""}
                aria-current={i === active}
                aria-label={`Scene ${scene.index}: ${scene.eyebrow}`}
                onClick={() => goTo(i)}
              >
                <span>{scene.index}</span>
                <em>{scene.eyebrow}</em>
              </button>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}
