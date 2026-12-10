function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M16.37 1.43c0 1.14-.42 2.2-1.26 3.06-.9.93-1.98 1.47-3.13 1.38a3.9 3.9 0 0 1-.03-.53c0-1.13.48-2.3 1.3-3.14.42-.43.94-.79 1.58-1.05.63-.27 1.24-.42 1.82-.44.02.24.03.48.03.72h-.31zM20.9 17.2c-.5 1.15-.74 1.66-1.38 2.68-.9 1.43-2.17 3.2-3.74 3.22-1.4.01-1.76-.9-3.65-.9-1.9 0-2.29.88-3.7.92-1.56.03-2.75-1.54-3.65-2.97-2.5-3.95-2.76-8.58-1.22-11.03 1.1-1.75 2.83-2.77 4.45-2.77 1.65 0 2.7.9 4.05.9 1.32 0 2.12-.9 4.04-.9 1.45 0 2.98.79 4.08 2.15-3.58 1.96-3.02 7.05.72 8.7z"
      />
    </svg>
  );
}

function PlayMark() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M3.6 2.1a1 1 0 0 0-.6.9v18a1 1 0 0 0 1.53.85l15.2-9a1 1 0 0 0 0-1.7l-15.2-9a1 1 0 0 0-.93-.05z"
      />
    </svg>
  );
}

const STORES = [
  {
    key: "apple",
    small: "Download on the",
    name: "App Store",
    icon: <AppleMark />,
    note: "App Store",
  },
  {
    key: "google",
    small: "Get it on",
    name: "Google Play",
    icon: <PlayMark />,
    note: "Google Play",
  },
];

/** Store buttons. No links are wired up until real store URLs exist. */
export function StoreButtons({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <div className={`stores stores--${size}`}>
      {STORES.map((store) => (
        <button
          key={store.key}
          type="button"
          className="store"
          aria-disabled="true"
          title={`EchoReader is coming soon to the ${store.note}`}
        >
          <span className="store__icon">{store.icon}</span>
          <span className="store__text">
            <em>{store.small}</em>
            <strong>{store.name}</strong>
          </span>
          <span className="store__soon">Coming soon</span>
        </button>
      ))}
    </div>
  );
}
