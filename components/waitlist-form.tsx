"use client";

import { FormEvent, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Status = "idle" | "loading" | "success" | "error";

export function WaitlistForm({ configured }: { configured: boolean }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();

    if (!trimmed) {
      setStatus("error");
      setMessage("Enter an email address.");
      return;
    }

    if (!configured) {
      setStatus("error");
      setMessage(
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then create a waitlist table.",
      );
      return;
    }

    setStatus("loading");
    setMessage("");

    try {
      const supabase = createClient();
      const { error } = await supabase.from("waitlist").insert({ email: trimmed });

      if (error) {
        throw error;
      }

      setStatus("success");
      setMessage("You're on the list. We'll be in touch.");
      setEmail("");
    } catch (error) {
      setStatus("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not join the waitlist. Try again shortly.",
      );
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 flex w-full max-w-md flex-col gap-3">
      <label htmlFor="waitlist-email" className="text-sm text-fog">
        Work email
      </label>
      <input
        id="waitlist-email"
        type="email"
        name="email"
        autoComplete="email"
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@company.com"
        className="rounded-md border border-line bg-ink-elevated px-4 py-3 text-ivory outline-none transition-[border-color,box-shadow] placeholder:text-fog/60 focus:border-edge/50 focus:shadow-[0_0_0_3px_rgba(111,214,176,0.15)]"
      />
      <button
        type="submit"
        disabled={status === "loading"}
        className="mt-1 inline-flex items-center justify-center rounded-md bg-edge px-5 py-3 text-sm font-semibold text-ink transition-[transform,background-color,opacity] hover:-translate-y-0.5 hover:bg-[#8ae0c0] disabled:translate-y-0 disabled:opacity-60"
      >
        {status === "loading" ? "Joining…" : "Request access"}
      </button>
      {message ? (
        <p
          role="status"
          className={`text-sm ${status === "success" ? "text-edge" : "text-[#e08b8b]"}`}
        >
          {message}
        </p>
      ) : null}
    </form>
  );
}
