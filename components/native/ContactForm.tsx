"use client";

import { useState } from "react";
import type { FormEvent } from "react";

export default function ContactForm() {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setStatus("");
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (response.ok && body.ok) {
        setStatus("Your message was stored. The owner reads new messages by hand, so give a few days for a reply.");
        form.reset();
      } else {
        setStatus(body.error === "invalid_email" ? "That email address does not look complete — please check it."
          : body.error === "empty_message" ? "Write a short message before sending."
          : "Your message could not be stored just now. Please try again in a moment.");
      }
    } catch {
      setStatus("The message could not be sent — check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="contact-form" data-shipsite-contact onSubmit={onSubmit}>
      <label className="contact-field">
        <span>Your email (for the reply)</span>
        <input type="email" name="email" required autoComplete="email" placeholder="you@example.com" />
      </label>
      <label className="contact-field">
        <span>Your message</span>
        <textarea name="message" required rows={7} placeholder="Which figure looked wrong, which browser you used, what you expected…" />
      </label>
      <button type="submit" className="at-btn-primary" aria-busy={pending} disabled={pending}>
        {pending ? "Sending…" : "Send message"}
      </button>
      <p data-shipsite-status role="status" aria-live="polite" className="contact-status">{status}</p>
    </form>
  );
}
