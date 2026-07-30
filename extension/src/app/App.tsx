import { useEffect, type CSSProperties } from "react";

import { signInWithGoogleAccount, signOutAccount } from "../lib/auth";
import type { RuntimeMessage } from "../lib/messages";
import { usePopupStore } from "../lib/store";

const actionButtonStyle: CSSProperties = {
  border: "none",
  borderRadius: 12,
  padding: "10px 14px",
  fontWeight: 600,
  cursor: "pointer"
};

export function App() {
  const { status, detail, lastSpeakerLabel, lastEnglish, lastHindi, setCaption, setStatus } = usePopupStore();
  const isRunning = status === "running";
  const isStarting = status === "starting";
  const statusLabel = isRunning ? "Live" : status === "paused" ? "Paused" : status === "error" ? "Needs attention" : "Ready";

  useEffect(() => {
    void chrome.storage.local.get([
      "popupStatus",
      "popupDetail",
      "popupLastSpeakerLabel",
      "popupLastEnglish",
      "popupLastHindi"
    ]).then((stored) => {
      if (stored.popupStatus && stored.popupDetail) {
        setStatus(stored.popupStatus, stored.popupDetail);
      }

      if (stored.popupLastSpeakerLabel || stored.popupLastEnglish || stored.popupLastHindi) {
        setCaption(stored.popupLastSpeakerLabel ?? "", stored.popupLastEnglish ?? "", stored.popupLastHindi ?? "");
      }
    });

    const listener = (message: RuntimeMessage) => {
      if (message.type === "overlay.caption") {
        setCaption(message.speakerLabel ?? "", message.english, message.hindi ?? "");
      }

      if (message.type === "session.status") {
        setStatus(message.status, message.detail);
      }
    };

    const wrappedListener = (message: unknown) => listener(message as RuntimeMessage);
    chrome.runtime.onMessage.addListener(wrappedListener);
    return () => chrome.runtime.onMessage.removeListener(wrappedListener);
  }, [setCaption, setStatus]);

  async function sendCommand(type: "session.start" | "session.pause" | "session.stop") {
    await chrome.runtime.sendMessage({ type });
  }

  return (
    <main className="shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Google Meet only</p>
          <h1>VaaniBridge</h1>
        </div>
        <span className={`pill pill-${status}`}>{statusLabel}</span>
      </header>

      <p className="status">{detail}</p>

      <section className="panel">
        <button
          className="primaryButton"
          style={{ ...actionButtonStyle }}
          onClick={() => { void sendCommand(isRunning ? "session.stop" : "session.start"); }}
          disabled={isStarting}
        >
          {isRunning ? "Stop translation" : isStarting ? "Starting..." : "Start translation"}
        </button>

        <div className="actionRow">
          <button
            className="secondaryButton"
            style={{ ...actionButtonStyle }}
            onClick={() => { void sendCommand("session.pause"); }}
          >
            Pause
          </button>
          <button
            className="ghostButton"
            style={{ ...actionButtonStyle }}
            onClick={() => { void signInWithGoogleAccount().then(() => setStatus("idle", "Signed in with Google")); }}
          >
            Sign in
          </button>
          <button
            className="ghostButton"
            style={{ ...actionButtonStyle }}
            onClick={() => { void signOutAccount().then(() => setStatus("idle", "Signed out")); }}
          >
            Sign out
          </button>
        </div>
      </section>

      <section className="card transcriptCard">
        <div className="cardHeader">
          <h2>Live captions</h2>
          <span className="hint">English to Hindi</span>
        </div>
        <div className="captionBlock">
          <span className="captionLabel">English</span>
          {lastSpeakerLabel ? <p className="captionSpeaker">{lastSpeakerLabel}</p> : null}
          <p>{lastEnglish || "Waiting for speech from the meeting tab."}</p>
        </div>
        <div className="captionBlock accent">
          <span className="captionLabel">Hindi</span>
          {lastSpeakerLabel ? <p className="captionSpeaker">{lastSpeakerLabel}</p> : null}
          <p>{lastHindi || "Hindi translation will appear here."}</p>
        </div>
      </section>

      <section className="card checklist">
        <h2>Before you start</h2>
        <p>1. Keep the server running on the same port as `VITE_API_BASE_URL`.</p>
        <p>2. Open the active Google Meet tab before pressing Start.</p>
        <p>3. Use headphones to avoid translated audio looping back into the meeting.</p>
      </section>
    </main>
  );
}
