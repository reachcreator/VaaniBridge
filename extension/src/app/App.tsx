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

// Map technical error messages to user-friendly text
function friendlyDetail(detail: string): string {
  const d = detail.toLowerCase();
  if (!d) return detail;

  if (d.includes("open an active google meet tab") || d.includes("meet.google.com")) {
    return "Open a Google Meet tab first, then press Start.";
  }
  if (d.includes("already being captured") || d.includes("already captured")) {
    return "This meeting is already being captured. Stop the other session first.";
  }
  if (d.includes("authentication") || d.includes("sign-in") || d.includes("sign in")) {
    return "Please sign in with Google first.";
  }
  if (d.includes("websocket") || d.includes("connection") || d.includes("realtime")) {
    return "Cannot reach the VaaniBridge server. Make sure it is running on port 8080.";
  }
  if (d.includes("api key") || d.includes("sarva")) {
    return "The server needs a valid Sarvam API key. Check the .env file.";
  }
  if (d.includes("getusermedia") || d.includes("audio") || d.includes("microphone")) {
    return "Could not capture meeting audio. Check that the meeting tab is playing sound.";
  }
  if (d.includes("rate limit") || d.includes("429")) {
    return "Translation is busy for a moment — it will catch up shortly.";
  }
  if (d.includes("translation") || d.includes("translate")) {
    return "Hindi translation is temporarily delayed — it will appear shortly.";
  }
  return detail;
}

export function App() {
  const { status, detail, lastSpeakerLabel, lastEnglish, lastHindi, setCaption, setStatus } = usePopupStore();
  const isRunning = status === "running";
  const isStarting = status === "starting";
  const isError = status === "error";
  const statusLabel = isRunning ? "Live" : status === "paused" ? "Paused" : isError ? "Needs attention" : "Ready";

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
    try {
      await chrome.runtime.sendMessage({ type });
    } catch (error) {
      setStatus("error", error instanceof Error ? error.message : "Something went wrong. Try again.");
    }
  }

  return (
    <main className="shell">
      <header className="hero">
        <div className="brand">
          <img src="logo.png" alt="VaaniBridge" className="logo" />
          <div>
            <p className="eyebrow">Google Meet</p>
            <h1>VaaniBridge</h1>
          </div>
        </div>
        <span className={`pill pill-${status}`}>{statusLabel}</span>
      </header>

      <p className={`status ${isError ? "status-error" : ""}`}>{friendlyDetail(detail)}</p>

      <section className="panel">
        <button
          className="primaryButton"
          style={{ ...actionButtonStyle }}
          onClick={() => { void sendCommand(isRunning ? "session.stop" : "session.start"); }}
          disabled={isStarting}
        >
          {isRunning ? "■ Stop translation" : isStarting ? "Starting..." : "▶ Start translation"}
        </button>

        <div className="actionRow">
          <button
            className="secondaryButton"
            style={{ ...actionButtonStyle }}
            onClick={() => { void sendCommand("session.pause"); }}
            disabled={!isRunning}
          >
            ⏸ Pause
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
          <span className="hint">EN → हिंदी</span>
        </div>
        <div className="captionBlock">
          <span className="captionLabel">English</span>
          {lastSpeakerLabel ? <p className="captionSpeaker">🗣 {lastSpeakerLabel}</p> : null}
          <p>{lastEnglish || "Waiting for speech from the meeting..."}</p>
        </div>
        <div className="captionBlock accent">
          <span className="captionLabel">Hindi</span>
          {lastSpeakerLabel ? <p className="captionSpeaker">🗣 {lastSpeakerLabel}</p> : null}
          <p>{lastHindi || "हिंदी अनुवाद यहाँ दिखेगा"}</p>
        </div>
      </section>

      <section className="card checklist">
        <h2>Before you start</h2>
        <p>1. Keep the server running on port 8080.</p>
        <p>2. Open the Google Meet tab before pressing Start.</p>
        <p>3. Use headphones so translated audio doesn't loop back.</p>
      </section>
    </main>
  );
}
