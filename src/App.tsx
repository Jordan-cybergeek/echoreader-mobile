import { Contact } from "./components/Contact";
import { Download } from "./components/Download";
import { EchoPlus } from "./components/EchoPlus";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { HowItWorks } from "./components/HowItWorks";
import { Nav } from "./components/Nav";
import { Pricing } from "./components/Pricing";
import { SampleStory } from "./components/SampleStory";
import { Showcase } from "./components/Showcase";

export default function App() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Nav />
      <main id="main">
        <Hero />
        <Showcase />
        <EchoPlus />
        <Pricing />
        <SampleStory />
        <HowItWorks />
        <Contact />
        <Download />
      </main>
      <Footer />
    </>
  );
}
