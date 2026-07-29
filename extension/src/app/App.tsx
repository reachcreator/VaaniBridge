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
  const { status, detail, lastEnglish, lastHindi, setCaption, setStatus } = usePopupStore();

  useEffect(() => {
    const listener = (message: RuntimeMessage) => {
      if (message.type === "overlay.caption") {
        setCaption(message.english, message.hindi ?? "");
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
      <header>
        <p className="eyebrow">Google Meet only</p>
        <h1>VaaniBridge</h1>
        <p className="status">{detail}</p>
      </header>

      <section className="grid">
        <button
          style={{ ...actionButtonStyle, background: "#0f766e", color: "#f8fafc" }}
          onClick={() => { void signInWithGoogleAccount().then(() => setStatus("idle", "Signed in")); }}
        >
          Continue with Google
        </button>
        <button
          style={{ ...actionButtonStyle, background: "#e2e8f0", color: "#0f172a" }}
          onClick={() => { void signOutAccount().then(() => setStatus("idle", "Signed out")); }}
        >
          Sign out
        </button>
      </section>

      <section className="grid">
        <button
          style={{ ...actionButtonStyle, background: "#111827", color: "#f8fafc" }}
          onClick={() => { void sendCommand("session.start"); }}
          disabled={status === "starting" || status === "running"}
        >
          Start Translation
        </button>
        <button
          style={{ ...actionButtonStyle, background: "#f59e0b", color: "#111827" }}
          onClick={() => { void sendCommand("session.pause"); }}
        >
          Pause
        </button>
        <button
          style={{ ...actionButtonStyle, background: "#dc2626", color: "#f8fafc" }}
          onClick={() => { void sendCommand("session.stop"); }}
        >
          Stop
        </button>
      </section>

      <section className="card">
        <h2>Latest captions</h2>
        <p><strong>EN:</strong> {lastEnglish || "Waiting for speech..."}</p>
        <p><strong>HI:</strong> {lastHindi || "Translation will appear here."}</p>
      </section>

      <section className="card small">
        <p>Privacy defaults: no raw audio storage, no transcript retention, no Gmail mailbox scopes.</p>
        <p>Use headphones to avoid translated audio feeding back into the meeting.</p>
      </section>
    </main>
  );
}
