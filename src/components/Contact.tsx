import { useState } from "react";
import { CONTACT_ENDPOINT, CONTACT_TOPICS } from "../data";
import { Reveal } from "./Reveal";

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "done"; text: string } | { kind: "error"; text: string };

export function Contact() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setStatus({ kind: "sending" });
    try {
      const response = await fetch(CONTACT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(data.get("name") || ""),
          email: String(data.get("email") || ""),
          topic: String(data.get("topic") || ""),
          message: String(data.get("message") || ""),
          website: String(data.get("website") || ""),
        }),
      });
      const result = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(result.error || "Your message could not be sent. Please try again.");
      form.reset();
      setStatus({ kind: "done", text: result.message || "Thank you. Your message was sent." });
    } catch (error) {
      setStatus({
        kind: "error",
        text: error instanceof Error ? error.message : "Your message could not be sent. Please try again.",
      });
    }
  }

  return (
    <section className="contact" id="contact">
      <div className="container contact__in">
        <Reveal className="contact__copy">
          <span className="eyebrow">Contact</span>
          <h2>Write to us.</h2>
          <p className="lede">
            Questions, support or press — send a message and our team will reply by email.
          </p>
          <ul className="contact__notes">
            <li>We answer from our support inbox, usually within two working days.</li>
            <li>Your message goes straight to our team. No address to copy.</li>
          </ul>
        </Reveal>

        <Reveal className="contact__panel" delay={120}>
          <form className="contact__form" onSubmit={onSubmit}>
            <div className="contact__row">
              <label>
                Your name
                <input name="name" type="text" autoComplete="name" minLength={2} maxLength={80} required />
              </label>
              <label>
                Your email
                <input name="email" type="email" autoComplete="email" maxLength={254} required />
              </label>
            </div>
            <label>
              Topic
              <select name="topic" defaultValue={CONTACT_TOPICS[0]} required>
                {CONTACT_TOPICS.map((topic) => (
                  <option key={topic} value={topic}>
                    {topic}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Message
              <textarea name="message" rows={5} minLength={10} maxLength={2000} required />
            </label>
            <div className="contact__trap" aria-hidden="true">
              <label>
                Website
                <input name="website" type="text" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <div className="contact__foot">
              <button className="btn btn--primary" type="submit" disabled={status.kind === "sending"}>
                {status.kind === "sending" ? "Sending…" : "Send message"}
              </button>
              <p
                className={`contact__status${status.kind === "error" ? " is-error" : ""}${status.kind === "done" ? " is-done" : ""}`}
                role="status"
                aria-live="polite"
              >
                {status.kind === "done" || status.kind === "error" ? status.text : ""}
              </p>
            </div>
          </form>
        </Reveal>
      </div>
    </section>
  );
}
