"use client";

import { useEffect, useRef } from "react";

const CLIENT_DEDUPE_MS = 10 * 1000;
const HEARTBEAT_INTERVAL_MS = 5 * 1000;

function collectClientTelemetry() {
  let timezone = "";
  let utcOffset = "";
  let language = "";
  let screenSize = "";
  let referrer = "";

  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const offsetMinutes = -new Date().getTimezoneOffset();
    const sign = offsetMinutes >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMinutes);
    const hrs = String(Math.floor(abs / 60)).padStart(2, "0");
    const mins = String(abs % 60).padStart(2, "0");
    utcOffset = `UTC${sign}${hrs}:${mins}`;
    language = navigator.language || "";
    if (window.screen?.width && window.screen?.height) {
      screenSize = `${window.screen.width}x${window.screen.height}`;
    }
    if (document.referrer) {
      const refUrl = new URL(document.referrer);
      if (refUrl.origin !== window.location.origin) {
        referrer =
          refUrl.hostname + (refUrl.pathname !== "/" ? refUrl.pathname : "");
      }
    }
  } catch {
    // Ignore client telemetry access failures
  }

  return { timezone, utcOffset, language, screenSize, referrer };
}

export function AnalyticsTracker({ path }: { path: string }) {
  const trackedRef = useRef<string | null>(null);
  const lastHeartbeatRef = useRef<number>(0);

  useEffect(() => {
    function sendVisit(heartbeat: boolean) {
      const telemetry = collectClientTelemetry();
      fetch("/api/analytics/visit", {
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ path, heartbeat, ...telemetry }),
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
