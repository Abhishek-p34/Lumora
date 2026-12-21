import { useCallback, useEffect, useRef, useState } from "react";
import API from "../services/api";

function WellbeingConsentCard() {
  const [hasToken] = useState(() =>
    typeof window !== "undefined" && Boolean(window.localStorage.getItem("token"))
  );
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [loading, setLoading] = useState(hasToken);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const segmentRef = useRef(null);

  useEffect(() => {
    if (!hasToken) return undefined;

    let active = true;
    API.get("/wellbeing/preferences")
      .then(({ data }) => {
        if (active) {
          setTrackingEnabled(data?.preferences?.trackingEnabled === true);
        }
      })
      .catch(() => {
        if (active) setNotice("Could not load your tracking preference. Try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasToken]);

  const reportSessionError = useCallback(() => {
    setNotice("A screen-time session could not be saved. It will not include any content.");
  }, []);

  const flushSession = useCallback(async () => {
    const segment = segmentRef.current;
    if (!segment) return;

    segmentRef.current = null;
    const durationSeconds = Math.floor((performance.now() - segment.startedAtMonotonic) / 1000);
    if (durationSeconds < 1) return;

    try {
      await API.post("/wellbeing/sessions", {
        feature: "home",
        durationSeconds,
        startedAt: new Date(segment.startedAt).toISOString(),
      });
    } catch {
      reportSessionError();
    }
  }, [reportSessionError]);

  useEffect(() => {
    if (!trackingEnabled) return undefined;

    const startSegment = () => {
      if (!segmentRef.current && document.visibilityState === "visible") {
        segmentRef.current = {
          startedAt: Date.now(),
          startedAtMonotonic: performance.now(),
        };
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void flushSession();
      } else {
        startSegment();
      }
    };

    startSegment();
    const intervalId = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      await flushSession();
      startSegment();
    }, 60_000);

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", flushSession);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", flushSession);
      void flushSession();
    };
  }, [trackingEnabled, flushSession]);

  const handleToggle = async () => {
    const nextValue = !trackingEnabled;
    setSaving(true);
    setNotice("");

    if (!nextValue) await flushSession();

    try {
      const { data } = await API.patch("/wellbeing/preferences", {
        trackingEnabled: nextValue,
      });
      setTrackingEnabled(data?.preferences?.trackingEnabled === true);
    } catch {
      setNotice("Could not update your tracking preference. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="wellbeing-card surface-card" aria-labelledby="wellbeing-title">
      <div className="wellbeing-copy">
        <span className="eyebrow">YOUR WELLBEING</span>
        <h2 id="wellbeing-title">Screen time</h2>
        <p>
          When enabled, LUMORA records how long this page stays visible and its broad section
          category. It never records your posts, messages, or detailed browsing history. You can
          turn tracking off at any time.
        </p>
      </div>
      <div className="wellbeing-controls">
        <span className="wellbeing-status" aria-live="polite">
          {loading
            ? "Loading your preference…"
            : trackingEnabled
              ? "Tracking is on"
              : "Tracking is off"}
        </span>
        <button
          className="button-gradient"
          type="button"
          aria-pressed={trackingEnabled}
          disabled={!hasToken || loading || saving}
          onClick={handleToggle}
        >
          {saving
            ? "Saving…"
            : trackingEnabled
              ? "Turn off tracking"
              : "Turn on tracking"}
        </button>
      </div>
      {!hasToken && <p className="wellbeing-notice">Sign in to choose your screen-time setting.</p>}
      {notice && <p className="wellbeing-notice" role="status">{notice}</p>}
    </section>
  );
}

export default WellbeingConsentCard;
