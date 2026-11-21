"use client";

import { useEffect } from "react";

/**
 * The landing-page visit ping.
 *
 * The browser tells the backend "this page was viewed". The backend decides
 * which bucket it belongs to and hashes the visitor id, so nothing
 * identifying leaves the browser.
 *
 * Rules that keep the counter honest:
 *
 * 1. **One ping per page view.** The effect runs once per mount and the
 *    `sessionStorage` guard prevents a double ping when React re-runs the
 *    effect in Strict Mode (development double-render) or when the user
 *    comes back to the page within the same session.
 * 2. **A failed ping is silent.** The counter is best-effort; a network
 *    error must never produce a console warning or a broken UI.
 * 3. **No third-party script.** The ping goes to the backend the app
 *    already talks to, so there is no extra cookie banner and no external
 *    tracker.
 */

/** How long a page view counts as "the same visit" for the same tab. */
const PING_KEY = "cor-visited";
const PING_WINDOW_MS = 30 * 60 * 1000;

/** The key of the long-lived, opaque visitor id. */
const VISITOR_KEY = "cor-visitor";

function readVisitorId(): string | null {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing && existing.length >= 8) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random()
            .toString(36)
            .slice(2)}`;
    window.localStorage.setItem(VISITOR_KEY, generated);
    return generated;
  } catch {
    // Private mode or a storage-blocking browser: fall back to no visitor id.
    // The view is still counted; only the unique-visitor count is skipped.
    return null;
  }
}

export function TrafficPing({ path }: { path?: string }) {
  useEffect(() => {
    try {
      const now = Date.now();
      const last = Number(window.sessionStorage.getItem(PING_KEY) ?? "0");
      if (now - last < PING_WINDOW_MS) {
        return;
      }
      window.sessionStorage.setItem(PING_KEY, String(now));
    } catch {
      // A storage failure must not stop the ping.
    }

    const visitorId = readVisitorId();
    const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

    if (!baseUrl) {
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);

    void fetch(`${baseUrl.replace(/\/+$/, "")}/api/v1/public/traffic`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(path ? { path } : {}),
        ...(visitorId ? { visitor_id: visitorId } : {})
      }),
      keepalive: true,
      signal: controller.signal
    })
      .catch(() => {
        // The counter is best-effort.
      })
      .finally(() => {
        clearTimeout(timeout);
      });
  }, [path]);

  return null;
}
