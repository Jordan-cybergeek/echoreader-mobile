# Drop-in assets

The site renders designed **placeholders** for anything not supplied yet. Nothing in the
folder is pretending to be real app UI.

## Logo

1. Save your original EchoReader logo (transparent PNG or SVG) as `public/assets/logo.png`.
2. Open `src/data.ts` and set `LOGO_SRC = "/assets/logo.png"`.

The original artwork is never modified — it is only sized and displayed. Until then the
header and footer show a temporary wordmark.

## App screenshots

Save real screenshots as:

```
public/assets/screens/home.png
public/assets/screens/library.png
public/assets/screens/discover.png
public/assets/screens/player.png
public/assets/screens/plan.png
public/assets/screens/voices.png
```

Then map them in `SCREEN_IMAGES` in `src/data.ts`:

```ts
export const SCREEN_IMAGES: Partial<Record<ScreenId, string>> = {
  home: "/assets/screens/home.png",
  library: "/assets/screens/library.png",
  discover: "/assets/screens/discover.png",
  player: "/assets/screens/player.png",
  plan: "/assets/screens/plan.png",
  voices: "/assets/screens/voices.png",
};
```

Recommended: 1179 × 2556 (iPhone 15 Pro portrait), PNG or WebP, under ~400 KB each.
The images are cropped with `object-fit: cover` inside the phone screen.

Any screen left unmapped keeps its labelled placeholder.
