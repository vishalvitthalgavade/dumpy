"use client";

import { useEffect, useRef } from "react";

const CLIENT_DEDUPE_MS = 10 * 1000;
const HEARTBEAT_INTERVAL_MS = 5 * 1000;

export function AnalyticsTracker({ path }: { path: string }) {
  const trackedRef = useRef<string | null>(null);
  const lastHeartbeatRef = useRef<number>(0);

  useEffect(() => {
    function sendVisit(heartbeat: boolean) {
      fetch("/api/analytics/visit", {
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ path, heartbeat }),
        headers: {
          "Content-Type": "application/json"
        },
        keepalive: true
      }).catch(() => undefined);
    }

    if (trackedRef.current !== path) {
      trackedRef.current = path;
      let shouldSend = true;
      try {
        const key = `dumpyard_visit:${path}`;
        const last = Number(window.sessionStorage.getItem(key) ?? 0);
        if (last > 0 && Date.now() - last < CLIENT_DEDUPE_MS) {
          shouldSend = false;
        } else {
          window.sessionStorage.setItem(key, String(Date.now()));
        }
      } catch {
        // Ignore storage failures
      }

      if (shouldSend) {
        lastHeartbeatRef.current = Date.now();
        sendVisit(false);
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        lastHeartbeatRef.current = Date.now();
        sendVisit(true);
      }
    }, HEARTBEAT_INTERVAL_MS);

    function onVisibilityChange() {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastHeartbeatRef.current >= HEARTBEAT_INTERVAL_MS
      ) {
        lastHeartbeatRef.current = Date.now();
        sendVisit(true);
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [path]);

  return null;
}
