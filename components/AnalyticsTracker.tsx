"use client";

import { useEffect, useRef } from "react";

const CLIENT_DEDUPE_MS = 5 * 60 * 1000;

export function AnalyticsTracker({ path }: { path: string }) {
  const trackedRef = useRef<string | null>(null);

  useEffect(() => {
    if (trackedRef.current === path) {
      return;
    }
    trackedRef.current = path;

    try {
      const key = `dumpyard_visit:${path}`;
      const last = Number(window.sessionStorage.getItem(key) ?? 0);
      if (last > 0 && Date.now() - last < CLIENT_DEDUPE_MS) {
        return;
      }
      window.sessionStorage.setItem(key, String(Date.now()));
    } catch {
      // Ignore storage failures in private browsing
    }

    const controller = new AbortController();

    fetch("/api/analytics/visit", {
      method: "POST",
      body: JSON.stringify({ path }),
      headers: {
        "Content-Type": "application/json"
      },
      keepalive: true,
      signal: controller.signal
    }).catch(() => undefined);

    return () => controller.abort();
  }, [path]);

  return null;
}
