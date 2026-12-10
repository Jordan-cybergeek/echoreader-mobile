import type { CSSProperties } from "react";
import {
  BOOKS,
  PLUS_VOICES,
  SCREEN_IMAGES,
  STANDARD_VOICES,
  type Book,
  type ScreenId,
} from "../data";

/* ------------------------------------------------------------------ atoms */

function Cover({ book, className = "" }: { book: Book; className?: string }) {
  return (
    <div
      className={`cv ${className}`}
      style={{ background: book.bg, ["--accent" as string]: book.accent } as CSSProperties}
      aria-hidden="true"
    >
      <span className="cv__rule" />
      <span className="cv__t">{book.title}</span>
      <span className="cv__a">{book.author}</span>
    </div>
  );
}

function StatusBar() {
  return (
    <div className="app-status" aria-hidden="true">
      <span>9:41</span>
      <span className="app-status__r">
        <i className="sig" />
        <i className="wifi" />
        <i className="batt" />
      </span>
    </div>
  );
}

function Head({ title, right }: { title: string; right?: "search" | "plus" }) {
  return (
    <div className="app-head">
      <div>
        <span className="app-brand">EchoReader</span>
        <h2 className="app-h1">{title}</h2>
      </div>
      <span className="app-head__actions" aria-hidden="true">
        {right === "search" && <i className="i-search" />}
        <span className="app-avatar" />
      </span>
    </div>
  );
}

function SectionHead({ children, action }: { children: string; action?: string }) {
  return (
    <div className="app-sec">
      <span>{children}</span>
      {action && <em>{action}</em>}
    </div>
  );
}

/* ------------------------------------------------------------------ home */

function HomeScreen() {
  return (
    <div className="app">
      <StatusBar />
      <Head title="Good evening, reader." />
      <div className="botd">
        <Cover book={BOOKS.saltRoad} className="cv--botd" />
        <div className="botd__b">
          <span className="tag">Book of the day</span>
          <h3>{BOOKS.saltRoad.title}</h3>
          <span className="app-meta">{BOOKS.saltRoad.author} · 312 pages</span>
          <p className="botd__q">“Some journeys begin long before you set out.”</p>
          <span className="botd__cta">Listen now</span>
        </div>
      </div>
      <SectionHead action="See all">Continue listening</SectionHead>
      <div className="cont">
        <Cover book={BOOKS.quietMachines} className="cv--cont" />
        <div className="cont__b">
          <span className="cont__t">Quiet Machines</span>
          <span className="app-meta">Chapter 7 · The Signal</span>
          <div className="bar">
            <span style={{ width: "42%" }} />
          </div>
          <span className="cont__time">42% · 18 min left</span>
        </div>
        <span className="i-play" aria-hidden="true" />
      </div>
      <SectionHead action="Manage">Saved books</SectionHead>
      <div className="shelf">
        <Cover book={BOOKS.staticField} />
        <Cover book={BOOKS.cartographer} />
        <Cover book={BOOKS.smallHours} />
        <div className="shelf__more">+4</div>
      </div>
      <SectionHead action="More">Recommended next</SectionHead>
      <div className="minirow">
        <Cover book={BOOKS.ultramarine} className="cv--reco" />
        <div>
          <span className="minirow__t">Nights in Ultramarine</span>
          <span className="app-meta">Ada Sorel · 7h 12m</span>
        </div>
        <span className="i-play i-play--sm" aria-hidden="true" />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- library */

function LibraryScreen() {
  return (
    <div className="app">
      <StatusBar />
      <Head title="Books" right="search" />
      <div className="tabs">
        <span className="is-on">All</span>
        <span>Uploaded</span>
        <span>Saved</span>
      </div>
      <div className="upload">
        <span className="upload__plus" aria-hidden="true" />
        <span className="upload__t">Upload a book</span>
        <span className="upload__s">EPUB · PDF · TXT</span>
      </div>
      <SectionHead action="12 books">Your library</SectionHead>
      <div className="grid">
        <div className="grid__i">
          <Cover book={BOOKS.saltRoad} />
          <span className="grid__p" style={{ width: "62%" }} />
        </div>
        <div className="grid__i">
          <Cover book={BOOKS.ultramarine} />
          <span className="grid__p" style={{ width: "18%" }} />
        </div>
        <div className="grid__i">
          <Cover book={BOOKS.cartographer} />
          <span className="grid__p" style={{ width: "84%" }} />
        </div>
        <div className="grid__i">
          <Cover book={BOOKS.quietMachines} />
          <span className="grid__p" style={{ width: "42%" }} />
        </div>
        <div className="grid__i">
          <Cover book={BOOKS.staticField} />
          <span className="grid__p" style={{ width: "100%" }} />
        </div>
        <div className="grid__i grid__i--add">
          <span className="upload__plus" aria-hidden="true" />
        </div>
      </div>
      <div className="note">Yours to organise. Yours to keep.</div>
    </div>
  );
}

/* -------------------------------------------------------------- discover */

function DiscoverScreen() {
  return (
    <div className="app">
      <StatusBar />
      <Head title="Discover" />
      <div className="search">
        <i className="i-search" aria-hidden="true" />
        <span>Title, author or mood</span>
      </div>
      <SectionHead>Browse by mood</SectionHead>
      <div className="moods">
        {["Atmospheric", "Thoughtful", "Restful", "Mysterious", "Hopeful"].map((m, i) => (
          <span key={m} className={`mood mood--${i}${i === 0 ? " is-on" : ""}`}>
            {m}
          </span>
        ))}
      </div>
      <SectionHead action="See all">Atmospheric picks</SectionHead>
      <div className="hrow">
        <div className="hrow__i">
          <div className="thumb thumb--a" />
          <span className="hrow__t">The Salt Road</span>
          <span className="hrow__s">Elena Marsh</span>
        </div>
        <div className="hrow__i">
          <div className="thumb thumb--b" />
          <span className="hrow__t">Small Hours</span>
          <span className="hrow__s">Rowan Pike</span>
        </div>
      </div>
      <SectionHead>Because you listened to Quiet Machines</SectionHead>
      <div className="minirow">
        <Cover book={BOOKS.ultramarine} className="cv--mini" />
        <div>
          <span className="minirow__t">Nights in Ultramarine</span>
          <span className="app-meta">Ada Sorel · 7h 12m</span>
        </div>
        <span className="i-play i-play--sm" aria-hidden="true" />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- player */

function PlayerScreen() {
  return (
    <div className="app app--player">
      <StatusBar />
      <div className="pl-top">
        <span className="chev" aria-hidden="true" />
        <span className="pl-top__c">
          Now playing
          <em>Chapter 7 · The Signal</em>
        </span>
        <span className="dots" aria-hidden="true" />
      </div>
      <div className="pl-art">
        <Cover book={BOOKS.quietMachines} className="cv--art" />
      </div>
      <div className="pl-meta">
        <h3>Quiet Machines</h3>
        <span>Idris Vale</span>
      </div>
      <div className="wave" aria-hidden="true">
        {Array.from({ length: 46 }).map((_, i) => {
          const h = 22 + Math.abs(Math.sin(i * 0.72) * 58) + (i % 5) * 4;
          return (
            <span
              key={i}
              className={i < 19 ? "is-played" : undefined}
              style={{ height: `${Math.min(100, h)}%` }}
            />
          );
        })}
      </div>
      <div className="pl-times">
        <span>12:04</span>
        <span>28:37</span>
      </div>
      <div className="pl-ctl">
        <span className="i-skip i-skip--b" aria-hidden="true" />
        <span className="i-play i-play--lg" aria-hidden="true" />
        <span className="i-skip" aria-hidden="true" />
      </div>
      <div className="voice">
        <span className="voice__av" style={{ background: STANDARD_VOICES[0].gradient }} aria-hidden="true" />
        <span className="voice__b">
          <em>Voice</em>
          <strong>Maya · Standard</strong>
        </span>
        <span className="voice__chg">Change</span>
      </div>
      <div className="pl-next">
        <SectionHead action="Chapters">Up next</SectionHead>
        <div className="pl-ch">
          <span>08</span>
          <p>The Longest Night</p>
          <em>31:12</em>
        </div>
        <div className="pl-ch is-muted">
          <span>09</span>
          <p>Everything Returns</p>
          <em>26:54</em>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ plan */

function PlanScreen() {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="app">
      <StatusBar />
      <Head title="Plan" />
      <div className="ringcard">
        <svg viewBox="0 0 88 88" className="ring" aria-hidden="true">
          <circle cx="44" cy="44" r={r} className="ring__bg" />
          <circle
            cx="44"
            cy="44"
            r={r}
            className="ring__fg"
            strokeDasharray={c}
            strokeDashoffset={c * 0.28}
            transform="rotate(-90 44 44)"
          />
        </svg>
        <div className="ringcard__b">
          <span className="ringcard__n">72%</span>
          <span className="ringcard__l">of this month’s goal</span>
          <span className="ringcard__s">6h 20m listened · goal 9h</span>
        </div>
      </div>
      <div className="stats">
        <div className="stat">
          <strong>42.5</strong>
          <span>Hours listened</span>
        </div>
        <div className="stat">
          <strong>7</strong>
          <span>Books finished</span>
        </div>
        <div className="stat">
          <strong>12</strong>
          <span>Day streak</span>
        </div>
      </div>
      <SectionHead action="This week">Listening</SectionHead>
      <div className="chart" aria-hidden="true">
        {[38, 62, 24, 78, 52, 88, 44].map((h, i) => (
          <span key={i} style={{ height: `${h}%` }} className={i === 5 ? "is-on" : undefined} />
        ))}
      </div>
      <SectionHead>Completed</SectionHead>
      <div className="done">
        <div className="done__i">
          <Cover book={BOOKS.staticField} className="cv--mini" />
          <span className="done__c" aria-hidden="true" />
        </div>
        <div className="done__i">
          <Cover book={BOOKS.cartographer} className="cv--mini" />
          <span className="done__c" aria-hidden="true" />
        </div>
        <div className="done__b">
          <strong>2 this month</strong>
          <span>Read. Listened. Finished.</span>
        </div>
      </div>
      <div className="ach">
        <span>Night owl</span>
        <span>Marathon</span>
        <span>Early bird</span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- voices */

function VoicesScreen() {
  return (
    <div className="app app--voices">
      <StatusBar />
      <div className="pl-top">
        <span className="chev" aria-hidden="true" />
        <span className="pl-top__c">
          Voice personalities
          <em>Choose how your book sounds</em>
        </span>
        <span className="pl-plus">Plus</span>
      </div>
      <SectionHead>Included with Echo</SectionHead>
      <div className="vrows">
        {STANDARD_VOICES.map((v, i) => (
          <div className={`vrow${i === 0 ? " is-on" : ""}`} key={v.name}>
            <span className="vrow__av" style={{ background: v.gradient }} aria-hidden="true" />
            <span className="vrow__b">
              <strong>{v.name}</strong>
              <em>
                {v.gender} · {v.tone}
              </em>
            </span>
            <span className="vrow__play" aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="pl-banner">
        <span className="pl-banner__k">EchoPlus</span>
        <strong>Unlock every personality</strong>
        <em>Exclusive voices, richer expression.</em>
      </div>
      <SectionHead>EchoPlus personalities</SectionHead>
      <div className="vrows">
        {PLUS_VOICES.map((v, i) => (
          <div className={`vrow vrow--plus${i === 0 ? " is-preview" : ""}`} key={v.name}>
            <span className="vrow__av" style={{ background: v.gradient }} aria-hidden="true" />
            <span className="vrow__b">
              <strong>
                {v.name}
                <i className="tag tag--plus">Plus</i>
              </strong>
              <em>
                {v.gender} · {v.tone}
              </em>
            </span>
            {i === 0 ? <span className="vrow__play" aria-hidden="true" /> : <span className="lock" aria-hidden="true" />}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ map */

const SCREEN_COMPONENTS: Record<ScreenId, () => JSX.Element> = {
  home: HomeScreen,
  library: LibraryScreen,
  discover: DiscoverScreen,
  player: PlayerScreen,
  plan: PlanScreen,
  voices: VoicesScreen,
};

/** Renders the real screenshot when supplied, otherwise a labelled placeholder UI. */
export function Screen({ id }: { id: ScreenId }) {
  const src = SCREEN_IMAGES[id];
  if (src) {
    return <img className="screen-img" src={src} alt={`EchoReader ${id} screen`} loading="lazy" />;
  }
  const Component = SCREEN_COMPONENTS[id];
  return (
    <>
      <Component />
      <span className="ph-tag">Placeholder preview</span>
    </>
  );
}
