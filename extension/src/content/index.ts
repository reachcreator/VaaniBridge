import type { OverlayCaptionMessage, TtsStatusMessage } from "../lib/messages";

const overlayId = "vaanibridge-overlay";
const audioId = "vaanibridge-audio-indicator";

function ensureOverlay(): HTMLDivElement {
  let element = document.getElementById(overlayId) as HTMLDivElement | null;
  if (!element) {
    element = document.createElement("div");
    element.id = overlayId;
    Object.assign(element.style, {
      position: "fixed",
      bottom: "92px",
      left: "24px",
      zIndex: "2147483647",
      width: "min(520px, calc(100vw - 48px))",
      padding: "16px",
      borderRadius: "18px",
      background: "rgba(13, 21, 36, 0.94)",
      color: "#f8fafc",
      boxShadow: "0 20px 50px rgba(0, 0, 0, 0.4)",
      backdropFilter: "blur(12px)",
      border: "1px solid rgba(255, 153, 51, 0.15)",
      fontFamily: "'Inter', 'Segoe UI', sans-serif"
    });
    document.body.appendChild(element);
  }
  return element;
}

function setAudioIndicator(visible: boolean): void {
  let indicator = document.getElementById(audioId) as HTMLDivElement | null;
  if (visible && !indicator) {
    indicator = document.createElement("div");
    indicator.id = audioId;
    Object.assign(indicator.style, {
      position: "fixed",
      bottom: "30px",
      left: "24px",
      zIndex: "2147483647",
      padding: "6px 12px",
      borderRadius: "999px",
      background: "rgba(255, 153, 51, 0.9)",
      color: "#fff",
      fontSize: "12px",
      fontWeight: "700",
      fontFamily: "'Inter', 'Segoe UI', sans-serif",
      boxShadow: "0 4px 16px rgba(255, 153, 51, 0.4)"
    });
    indicator.textContent = "🔊 Hindi audio playing";
    document.body.appendChild(indicator);
  } else if (!visible && indicator) {
    indicator.remove();
  }
}

chrome.runtime.onMessage.addListener((message: OverlayCaptionMessage | TtsStatusMessage) => {
  if (message.type === "tts.status") {
    setAudioIndicator(message.playing);
    return;
  }

  if (message.type !== "overlay.caption") {
    return;
  }

  const overlay = ensureOverlay();
  const speaker = message.speakerLabel ? `<div style="margin-top:10px;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#c4b5fd;">🗣 ${message.speakerLabel}</div>` : "";
  overlay.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#ffb88a;font-weight:600;">VaaniBridge · Live translation</div>
      <div style="font-size:10px;color:#6f8aa8;">EN → हिंदी</div>
    </div>
    ${speaker}
    <div style="margin-top:10px;font-size:15px;line-height:1.45;"><strong style="color:#67e8f9;">EN</strong> <span style="color:#e2e8f0;">${message.english}</span></div>
    <div style="margin-top:8px;font-size:17px;line-height:1.45;color:#fcd34d;"><strong style="color:#ff8a4c;">HI</strong> ${message.hindi ?? ""}</div>
  `;
});
