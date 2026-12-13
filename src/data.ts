/**
 * Brand + content configuration.
 *
 * LOGO_SRC is null until the original logo file is supplied. When it is, drop the
 * artwork into public/assets/logo.png and set the path below — the original file is
 * only ever sized, never restyled.
 */
export const LOGO_SRC: string | null = "/assets/logo.webp";

export type ScreenId = "home" | "library" | "discover" | "player" | "plan" | "voices";

/**
 * Real app screenshots (supplied by the app owner, only resized for the web).
 * Any screen without an entry renders a clearly labelled placeholder instead.
 */
export const SCREEN_IMAGES: Partial<Record<ScreenId, string>> = {
  home: "/assets/screens/home.webp",
  library: "/assets/screens/library.webp",
  discover: "/assets/screens/discover.webp",
  player: "/assets/screens/player.webp",
  plan: "/assets/screens/plan.webp",
  voices: "/assets/screens/voices.webp",
};

export type SceneId = "home" | "library" | "discover" | "plan" | "you";

/**
 * In-hand app shots for the "One app. Every chapter." section. All five are
 * registered to the same phone position, so only the screen appears to change.
 */
export const SHOWCASE_SHOTS: Record<SceneId, string> = {
  home: "/assets/showcase/home.webp",
  library: "/assets/showcase/library.webp",
  discover: "/assets/showcase/discover.webp",
  plan: "/assets/showcase/plan.webp",
  you: "/assets/showcase/you.webp",
};

export interface Book {
  title: string;
  author: string;
  bg: string;
  accent: string;
}

export const BOOKS: Record<string, Book> = {
  saltRoad: {
    title: "The Salt Road",
    author: "Elena Marsh",
    bg: "linear-gradient(155deg, #2a0f52 0%, #0b0a1c 58%, #071826 100%)",
    accent: "#b57bff",
  },
  quietMachines: {
    title: "Quiet Machines",
    author: "Idris Vale",
    bg: "linear-gradient(155deg, #04202c 0%, #071320 55%, #0a0a18 100%)",
    accent: "#4ff3ff",
  },
  staticField: {
    title: "A Field of Static",
    author: "Nora Bell",
    bg: "linear-gradient(155deg, #3d0a3a 0%, #150a24 55%, #06060f 100%)",
    accent: "#ff7ae8",
  },
  cartographer: {
    title: "The Last Cartographer",
    author: "Tomas Ried",
    bg: "linear-gradient(155deg, #0b1a4d 0%, #0a1030 55%, #05050d 100%)",
    accent: "#7d9bff",
  },
  ultramarine: {
    title: "Nights in Ultramarine",
    author: "Ada Sorel",
    bg: "linear-gradient(155deg, #131c56 0%, #0b0f2c 50%, #08051a 100%)",
    accent: "#ffb37a",
  },
  smallHours: {
    title: "Small Hours",
    author: "Rowan Pike",
    bg: "linear-gradient(155deg, #1d2b1c 0%, #0b1512 55%, #060a09 100%)",
    accent: "#a8ffb0",
  },
};

export interface Voice {
  name: string;
  tone: string;
  gender: "Female" | "Male";
  gradient: string;
}

export const STANDARD_VOICES: Voice[] = [
  {
    name: "Maya",
    tone: "Warm, conversational",
    gender: "Female",
    gradient: "linear-gradient(140deg, #9900FF, #164DFF)",
  },
  {
    name: "Julian",
    tone: "Deep, cinematic",
    gender: "Male",
    gradient: "linear-gradient(140deg, #164DFF, #00E5FF)",
  },
];

export const PLUS_VOICES: Voice[] = [
  {
    name: "Aria",
    tone: "Luminous, expressive",
    gender: "Female",
    gradient: "linear-gradient(140deg, #FF00D9, #9900FF)",
  },
  {
    name: "Kai",
    tone: "Velvet baritone",
    gender: "Male",
    gradient: "linear-gradient(140deg, #9900FF, #00E5FF)",
  },
  {
    name: "Nova",
    tone: "Bright, curious",
    gender: "Female",
    gradient: "linear-gradient(140deg, #00E5FF, #FF00D9)",
  },
];

export interface Scene {
  id: SceneId;
  index: string;
  eyebrow: string;
  title: string;
  body: string;
  highlights: string[];
  glow: string;
  note?: { label: string; text: string };
}

export const SCENES: Scene[] = [
  {
    id: "home",
    index: "01",
    eyebrow: "Home",
    title: "Your next chapter starts here.",
    body: "Pick up where you left off, discover your daily inspiration and find your next favourite book.",
    highlights: ["Book of the Day", "Featured quote", "Page count", "Saved books", "Continue listening"],
    glow: "#9900FF",
  },
  {
    id: "library",
    index: "02",
    eyebrow: "Your library",
    title: "Your library. Your way.",
    body: "Bring your personal collection together in one place. Upload your own books or explore the books already waiting for you.",
    highlights: ["Personal uploads", "Preloaded books", "Organised shelves", "Saved titles"],
    glow: "#164DFF",
  },
  {
    id: "discover",
    index: "03",
    eyebrow: "Discover",
    title: "Discover a world of stories.",
    body: "Find your next listening experience by exploring books that match your mood.",
    highlights: ["Atmospheric", "Thoughtful", "Restful", "Mysterious", "Hopeful"],
    glow: "#FF00D9",
  },
  {
    id: "plan",
    index: "04",
    eyebrow: "Reading plans",
    title: "A rhythm that fits your days.",
    body: "Set gentle rituals, return to the classics and keep a reading pace that belongs to you.",
    highlights: ["Your rituals", "New plan", "Reading journey", "Daily chapters"],
    glow: "#9900FF",
  },
  {
    id: "you",
    index: "05",
    eyebrow: "Your space",
    title: "Your library travels with you.",
    body: "Reading sessions, speech speed and your account — everything that makes the app yours, in one quiet corner.",
    highlights: ["Reading sessions", "Messages & support", "Speech speed", "Export library"],
    glow: "#164DFF",
  },
];

/**
 * The audio sample in the "Hear it for yourself" section. The recording lives in
 * public/assets/sample/ — the player reads the text below alongside it.
 */
export const SAMPLE_AUDIO = "/assets/sample/echo-story.mp3";

export const SAMPLE_TITLE = "One more chapter";

export interface SampleLine {
  cue?: string;
  text?: string;
}

export const SAMPLE_LINES: SampleLine[] = [
  {
    cue: "softly",
    text: "The rain had just stopped. Maya tucked the letter into her coat pocket and stepped outside. Across the street, the little bookshop was still glowing. She smiled. There was time for one more chapter.",
  },
  { cue: "pause" },
  { cue: "warmly", text: "Sit back, and let Echo read." },
];

export const MOODS = ["Atmospheric", "Thoughtful", "Restful", "Mysterious", "Hopeful"];

export const STEPS = [
  {
    n: "01",
    title: "Upload your books",
    body: "Bring your own books into your personal EchoReader library.",
  },
  {
    n: "02",
    title: "Choose your voice",
    body: "Explore different voices and find the sound you enjoy listening to.",
  },
  {
    n: "03",
    title: "Press play",
    body: "Sit back, relax and experience your books in a completely new way.",
  },
];

export const ECHOPLUS_POINTS = [
  {
    label: "Standard Echo",
    items: ["Two core voices — one male, one female", "Natural narration for every book", "Included with the app"],
    variant: "standard" as const,
  },
  {
    label: "EchoPlus",
    items: [
      "Exclusive voice personalities",
      "Richer expression, pace and tone",
      "More personalities added over time",
    ],
    variant: "plus" as const,
  },
];

export interface SocialLink {
  label: string;
  href: string;
  icon: "instagram" | "tiktok" | "facebook";
}

export const SOCIAL_LINKS: SocialLink[] = [
  {
    label: "Instagram",
    href: "https://www.instagram.com/echo_reader_app?jplx=b3RpbDFtM3JxejNi",
    icon: "instagram",
  },
  {
    label: "TikTok",
    href: "https://www.tiktok.com/@echo.reader4?_r=1&_t=ZS-9Bt6Lhn8iiC",
    icon: "tiktok",
  },
  {
    label: "Facebook",
    href: "https://www.facebook.com/share/1Lvqt1KuZu/",
    icon: "facebook",
  },
];

export interface PricingPlan {
  name: string;
  price: string;
  badge?: string;
  audience: string;
  variant: "free" | "plus" | "pro";
  features: string[];
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    name: "EchoReader Free",
    price: "$0",
    audience: "For getting started",
    variant: "free",
    features: [
      "Upload personal books",
      "Read PDF, EPUB and TXT books",
      "Basic reading customisation",
      "Reading progress tracking",
      "Bookmarks and highlights",
      "Limited AI questions",
      "Basic text-to-speech",
    ],
  },
  {
    name: "EchoReader Plus",
    price: "$4.44",
    badge: "Premium",
    audience: "For serious readers",
    variant: "plus",
    features: [
      "Everything in Free",
      "Larger monthly AI allowance",
      "AI book companion",
      "Unlimited chapter summaries (subject to fair-use limits)",
      "Advanced explanations and analysis",
      "Premium AI voices and personalities",
      "More text-to-speech usage",
      "Advanced reading statistics",
      "Personalised reading recommendations",
      "Priority AI model access",
    ],
  },
  {
    name: "EchoReader Pro",
    price: "$8.88",
    audience: "For power readers",
    variant: "pro",
    features: [
      "Everything in Plus",
      "Higher AI usage allowance",
      "Advanced AI conversations",
      "More premium voices",
      "Extended listening allowance",
      "Advanced learning and comprehension tools",
    ],
  },
];

export const FOOTER_LINKS = [
  { label: "Home", href: "#top" },
  { label: "Features", href: "#features" },
  { label: "EchoPlus", href: "#echoplus" },
  { label: "Pricing", href: "#pricing" },
  { label: "Download", href: "#download" },
  { label: "Contact", href: "#contact" },
];

/**
 * Contact form delivery. Messages are stored and emailed by the Echo Reader API,
 * so the support address is never shown in the page.
 */
export const CONTACT_ENDPOINT =
  "https://welcomed-firebrick-dunlin-77.hostingersite.com/api/contact.php";

export const CONTACT_TOPICS = [
  "General question",
  "Account and sign-in",
  "App support",
  "Press",
  "Partnerships",
  "Privacy and legal",
  "Something else",
];
