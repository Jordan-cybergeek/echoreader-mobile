import { useState, type ComponentType, type CSSProperties } from "react";
import {
  BOOKS,
  PLUS_VOICES,
  SCREEN_IMAGES,
  STANDARD_VOICES,
  type Book,
  type ScreenId,
} from "../data";
import "./screens-enhanced.css";

type PreviewProps = { onNavigate: (id: ScreenId) => void };
type CoverStyle = CSSProperties & { "--accent": string };
const SCREEN_LABELS: Record<ScreenId, string> = {
  home: "Home", library: "Library", discover: "Discover", player: "Player", plan: "Reading plan", voices: "Voices",
};
const LIBRARY_BOOKS = [
  { id: "saltRoad", book: BOOKS.saltRoad, progress: 62, saved: true, uploaded: false },
  { id: "ultramarine", book: BOOKS.ultramarine, progress: 18, saved: false, uploaded: true },
  { id: "cartographer", book: BOOKS.cartographer, progress: 84, saved: true, uploaded: true },
  { id: "quietMachines", book: BOOKS.quietMachines, progress: 42, saved: true, uploaded: false },
  { id: "staticField", book: BOOKS.staticField, progress: 100, saved: false, uploaded: true },
];

/* ------------------------------------------------------------------ atoms */

function Cover({ book, className = "" }: { book: Book; className?: string }) {
  return (
    <div
      className={`cv ${className}`}
      style={{ background: book.bg, "--accent": book.accent } as CoverStyle}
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
        {right === "plus" && <span className="pl-plus">Plus</span>}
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

function HomeScreen({ onNavigate }: PreviewProps) {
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
          <button type="button" className="botd__cta echo-preview-control" onClick={() => onNavigate("player")}>Explore the player</button>
        </div>
      </div>
      <SectionHead action="See all">Continue listening</SectionHead>
      <div className="cont">
        <Cover book={BOOKS.quietMachines} className="cv--cont" />
        <div className="cont__b">
          <span className="cont__t">Quiet Machines</span>
          <span className="app-meta">Chapter 7 · The Signal</span>
          <div className="bar" role="progressbar" aria-label="Quiet Machines reading progress" aria-valuenow={42} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: "42%" }} />
          </div>
          <span className="cont__time">42% · 18 min left</span>
        </div>
        <button type="button" className="i-play echo-preview-control" aria-label="Explore the Quiet Machines player" onClick={() => onNavigate("player")} />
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

function LibraryScreen({ onNavigate }: PreviewProps) {
  const [filter, setFilter] = useState<"All" | "Uploaded" | "Saved">("All");
  const books = LIBRARY_BOOKS.filter((item) => filter === "All" || (filter === "Saved" ? item.saved : item.uploaded));
  return (
    <div className="app">
      <StatusBar />
      <Head title="Books" right="search" />
      <div className="tabs" role="group" aria-label="Filter preview library">
        {(["All", "Uploaded", "Saved"] as const).map((label) => (
          <button type="button" key={label} className={`echo-preview-control${filter === label ? " is-on" : ""}`} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>
        ))}
      </div>
      <div className="upload">
        <span className="upload__plus" aria-hidden="true" />
        <span className="upload__t">Upload a book</span>
        <span className="upload__s">EPUB · PDF · TXT</span>
      </div>
      <SectionHead action={`${books.length} books`}>Your library</SectionHead>
      <div className="grid">
        {books.map(({ id, book, progress }) => (
          <article className="grid__i" key={id}>
            <Cover book={book} />
            <span className="grid__p" style={{ width: `${progress}%` }} aria-hidden="true" />
            <div className="grid__details"><strong>{book.title}</strong><span>{book.author}</span><span>{progress === 100 ? "Finished" : `${progress}% complete`}</span></div>
          </article>
        ))}
      </div>
      <p className="preview-status" role="status">{books.length} {filter.toLowerCase()} books in this sample library.</p>
      <button type="button" className="voice__chg echo-preview-control" onClick={() => onNavigate("discover")}>Find your next read</button>
      <div className="note">Sample library · your own books stay in the reader app.</div>
    </div>
  );
}

/* -------------------------------------------------------------- discover */

function DiscoverScreen() {
  const [mood, setMood] = useState("Atmospheric");
  const [query, setQuery] = useState("");
  const picks: Record<string, Book[]> = {
    Atmospheric: [BOOKS.saltRoad, BOOKS.smallHours],
    Thoughtful: [BOOKS.quietMachines, BOOKS.cartographer],
    Restful: [BOOKS.smallHours, BOOKS.ultramarine],
    Mysterious: [BOOKS.staticField, BOOKS.saltRoad],
    Hopeful: [BOOKS.cartographer, BOOKS.ultramarine],
  };
  const matching = picks[mood].filter((book) => `${book.title} ${book.author}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return (
    <div className="app">
      <StatusBar />
      <Head title="Discover" />
      <label className="search">
        <i className="i-search" aria-hidden="true" />
        <input className="preview-search" type="search" aria-label="Search sample books in the selected mood" placeholder="Search title or author" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <SectionHead>Browse by mood</SectionHead>
      <div className="moods">
        {Object.keys(picks).map((m, i) => (
          <button type="button" key={m} className={`mood mood--${i} echo-preview-control${m === mood ? " is-on" : ""}`} aria-pressed={m === mood} onClick={() => setMood(m)}>
            {m}
          </button>
        ))}
      </div>
      <SectionHead action={`${matching.length} picks`}>{`${mood} picks`}</SectionHead>
      <div className="hrow">
        {matching.map((book) => (
          <div className="hrow__i" key={book.title}>
            <Cover book={book} />
            <span className="hrow__t">{book.title}</span>
            <span className="hrow__s">{book.author}</span>
          </div>
        ))}
      </div>
      {!matching.length && <div className="preview-empty" role="status"><strong>No matching titles</strong><span>Try another mood or a shorter search.</span><button type="button" className="echo-preview-control" onClick={() => setQuery("")}>Clear search</button></div>}
      <p className="preview-status" role="status">{matching.length} sample titles match {mood.toLowerCase()}{query ? ` and ${query}` : ""}.</p>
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
          Player preview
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
      <p className="note">Visual preview · audio does not play on this screen.</p>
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
  const listenedMinutes = 390;
  const goalMinutes = 540;
  const completion = Math.min(100, Math.round(listenedMinutes / goalMinutes * 100));
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const listeningMinutes = [38, 62, 24, 78, 52, 88, 44];
  return (
    <div className="app">
      <StatusBar />
      <Head title="Plan" />
      <div className="ringcard" role="img" aria-label={`${completion}% of your sample monthly goal: 6 hours 30 minutes of 9 hours`}>
        <svg viewBox="0 0 88 88" className="ring" aria-hidden="true">
          <circle cx="44" cy="44" r={r} className="ring__bg" />
          <circle
            cx="44"
            cy="44"
            r={r}
            className="ring__fg"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - completion / 100)}
            transform="rotate(-90 44 44)"
          />
        </svg>
        <div className="ringcard__b">
          <span className="ringcard__n">{completion}%</span>
          <span className="ringcard__l">of this month’s goal</span>
          <span className="ringcard__s">6h 30m listened · goal 9h</span>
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
        {listeningMinutes.map((h, i) => (
          <span key={i} style={{ height: `${h}%` }} className={i === 5 ? "is-on" : undefined} />
        ))}
      </div>
      <div className="preview-weekdays" aria-hidden="true">{weekdays.map((day) => <span key={day}>{day}</span>)}</div>
      <p className="preview-status">Sample listening minutes: {weekdays.map((day, index) => `${day} ${listeningMinutes[index]}`).join(", ")}.</p>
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
  const [selectedVoice, setSelectedVoice] = useState(STANDARD_VOICES[0]?.name || "");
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
        {STANDARD_VOICES.map((v) => (
          <button type="button" className={`vrow echo-preview-control${v.name === selectedVoice ? " is-on" : ""}`} key={v.name} aria-pressed={v.name === selectedVoice} onClick={() => setSelectedVoice(v.name)}>
            <span className="vrow__av" style={{ background: v.gradient }} aria-hidden="true" />
            <span className="vrow__b">
              <strong>{v.name}</strong>
              <em>
                {v.gender} · {v.tone}
              </em>
            </span>
            <span className="preview-voice-selected">{v.name === selectedVoice ? "Selected" : "Select"}</span>
          </button>
        ))}
      </div>
      <p className="preview-status" role="status">{selectedVoice} selected for this design preview. No audio has been generated.</p>
      <div className="pl-banner">
        <span className="pl-banner__k">EchoPlus</span>
        <strong>More ways to hear a story</strong>
        <em>Exclusive voices, richer expression.</em>
      </div>
      <SectionHead>EchoPlus personalities</SectionHead>
      <div className="vrows">
        {PLUS_VOICES.map((v) => (
          <div className="vrow vrow--plus" key={v.name} role="group" aria-label={`${v.name}, premium voice, locked in this preview`}>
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
            <span className="lock" aria-hidden="true" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ map */

const SCREEN_COMPONENTS: Record<ScreenId, ComponentType<PreviewProps>> = {
  home: HomeScreen,
  library: LibraryScreen,
  discover: DiscoverScreen,
  player: PlayerScreen,
  plan: PlanScreen,
  voices: VoicesScreen,
};

const PREVIEW_NAV: { id: ScreenId; label: string; path: string }[] = [
  { id: "home", label: "Home", path: "m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" },
  { id: "library", label: "Books", path: "M4 4h5v16H4zM11 4h4v16h-4zM17 5l4-1 3 15-4 1z" },
  { id: "discover", label: "Discover", path: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM16 8l-3 5-5 3 3-5z" },
  { id: "plan", label: "Plan", path: "M5 3v4M19 3v4M3 9h18M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 9 3 3 5-5" },
  { id: "voices", label: "Voices", path: "M12 3v18M8 7v10M4 10v4M16 7v10M20 10v4" },
];

type ScreenProps = {
  id: ScreenId;
  mode?: "auto" | "preview";
  onScreenChange?: (id: ScreenId) => void;
};

function DesignedPreview({ id, onScreenChange, screenshotUnavailable = false }: ScreenProps & { screenshotUnavailable?: boolean }) {
  const [activeScreen, setActiveScreen] = useState(id);
  const Component = SCREEN_COMPONENTS[activeScreen];
  const navigate = (nextScreen: ScreenId) => {
    setActiveScreen(nextScreen);
    onScreenChange?.(nextScreen);
  };
  const activeNav = activeScreen === "player" ? "home" : activeScreen;
  return (
    <div className="echo-screen">
      <Component key={activeScreen} onNavigate={navigate} />
      <span className={screenshotUnavailable ? "preview-fallback-note" : "preview-note"}>{screenshotUnavailable ? "Illustrated preview" : "Design preview"}</span>
      <nav className="preview-nav" aria-label="Explore EchoReader design screens">
        {PREVIEW_NAV.map((item) => (
          <button type="button" key={item.id} aria-label={`Explore ${SCREEN_LABELS[item.id]}`} aria-current={activeNav === item.id ? "page" : undefined} onClick={() => navigate(item.id)}>
            <svg viewBox="0 0 26 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.path} /></svg>
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function ScreenshotPreview({ id, onScreenChange, src }: ScreenProps & { src: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (failed) return <DesignedPreview id={id} onScreenChange={onScreenChange} screenshotUnavailable />;
  return (
    <div className="echo-screen" aria-busy={!loaded}>
      {!loaded && <span className="preview-image-loading" role="status">Loading {SCREEN_LABELS[id].toLowerCase()} preview…</span>}
      <img className="screen-img" src={src} alt={`EchoReader ${SCREEN_LABELS[id].toLowerCase()} screen`} loading="lazy" decoding="async" onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
    </div>
  );
}

/** Prefer supplied app screenshots; use the interactive illustration if unavailable. */
export function Screen({ id, mode = "auto", onScreenChange }: ScreenProps) {
  const src = SCREEN_IMAGES[id];
  return mode === "auto" && src
    ? <ScreenshotPreview key={`${id}:${src}`} id={id} src={src} onScreenChange={onScreenChange} />
    : <DesignedPreview key={id} id={id} onScreenChange={onScreenChange} />;
}
