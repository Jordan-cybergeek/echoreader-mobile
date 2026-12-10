import { useEffect, useRef, useState, type CSSProperties } from "react";
import { SAMPLE_AUDIO, SAMPLE_LINES, SAMPLE_TITLE } from "../data";
import { Reveal } from "./Reveal";

const SKIP_SECONDS = 15;

function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

const rewindIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M3.2 12a8.8 8.8 0 1 0 2.6-6.3" />
    <path d="M2.9 3.4v5.3h5.3" />
    <text x="12" y="15" textAnchor="middle" fontSize="6.4" fontWeight="600" fill="currentColor" stroke="none">
      15
    </text>
  </svg>
);

const forwardIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M20.8 12a8.8 8.8 0 1 1-2.6-6.3" />
    <path d="M21.1 3.4v5.3h-5.3" />
    <text x="12" y="15" textAnchor="middle" fontSize="6.4" fontWeight="600" fill="currentColor" stroke="none">
      15
    </text>
  </svg>
);

const playIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M9 5.8v12.4L19.4 12 9 5.8z" fill="currentColor" stroke="none" />
  </svg>
);

const pauseIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M9 6v12M15 6v12" />
  </svg>
);

export function SampleStory() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio || unavailable) return;
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setPlaying(false);
      }
    } else {
      audio.pause();
    }
  };

  const skip = (delta: number) => {
    const audio = audioRef.current;
    if (!audio || unavailable) return;
    const end = Number.isFinite(audio.duration) ? audio.duration : 0;
    audio.currentTime = Math.min(Math.max(0, audio.currentTime + delta), end);
    setTime(audio.currentTime);
  };

  const seek = (value: number) => {
    const audio = audioRef.current;
    if (!audio || unavailable) return;
    audio.currentTime = value;
    setTime(value);
  };

  const progress = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;

  return (
    <section className="sample" id="sample">
      <div className="sample__glow" aria-hidden="true" />
      <div className="container">
        <Reveal className="sample__head">
          <span className="eyebrow">Hear it for yourself</span>
          <h2>
            This is what <span className="grad-text">Echo sounds like.</span>
          </h2>
          <p className="lede">
            A short sample from the app. Press play and listen to the same passage from the top —
            paced, paused and read the way EchoReader would read it to you.
          </p>
        </Reveal>

        <Reveal delay={90} className="sample__panel">
          <div className="sample__page">
            <div className="sample__story">
              <span className="sample__kicker">{SAMPLE_TITLE}</span>
              {SAMPLE_LINES.map((line, i) => (
                <p className="sample__line" key={i}>
                  {line.cue && <span className="sample__cue">[{line.cue}]</span>}
                  {line.text}
                </p>
              ))}
            </div>
          </div>

          <div className="sample__bar">
            <audio
              ref={audioRef}
              src={SAMPLE_AUDIO}
              preload="metadata"
              onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
              onDurationChange={(event) => setDuration(event.currentTarget.duration)}
              onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => {
                setPlaying(false);
                setTime(0);
              }}
              onError={() => setUnavailable(true)}
            />

            <div className="sample__controls">
              <button
                className="sample__skip"
                type="button"
                onClick={() => skip(-SKIP_SECONDS)}
                aria-label={`Back ${SKIP_SECONDS} seconds`}
                disabled={unavailable}
              >
                {rewindIcon}
              </button>
              <button
                className="sample__play"
                type="button"
                onClick={toggle}
                aria-label={playing ? "Pause sample" : "Play sample"}
                aria-pressed={playing}
                disabled={unavailable}
              >
                {playing ? pauseIcon : playIcon}
              </button>
              <button
                className="sample__skip"
                type="button"
                onClick={() => skip(SKIP_SECONDS)}
                aria-label={`Forward ${SKIP_SECONDS} seconds`}
                disabled={unavailable}
              >
                {forwardIcon}
              </button>
            </div>

            <div className="sample__track">
              <input
                className="sample__range"
                type="range"
                min={0}
                max={duration > 0 ? duration : 0}
                step={0.1}
                value={Math.min(time, duration > 0 ? duration : 0)}
                onChange={(event) => seek(Number(event.currentTarget.value))}
                aria-label="Sample progress"
                disabled={unavailable}
                style={{ "--p": `${progress}%` } as CSSProperties}
              />
              <div className="sample__times">
                <span>{clock(time)}</span>
                {unavailable && <span className="sample__pending">Sample narration coming soon</span>}
                <span>{clock(duration)}</span>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
