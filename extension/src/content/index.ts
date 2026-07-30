import type { OverlayCaptionMessage } from "../lib/messages";

const overlayId = "vaanibridge-overlay";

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
      background: "rgba(15, 23, 42, 0.92)",
      color: "#f8fafc",
      boxShadow: "0 20px 50px rgba(15, 23, 42, 0.35)",
      backdropFilter: "blur(12px)",
      fontFamily: "\"Segoe UI\", sans-serif"
    });
    document.body.appendChild(element);
  }

  return element;
}

chrome.runtime.onMessage.addListener((message: OverlayCaptionMessage) => {
  if (message.type !== "overlay.caption") {
    return;
  }

  const overlay = ensureOverlay();
  overlay.innerHTML = `
    <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #67e8f9;">Live translation</div>
    ${message.speakerLabel ? `<div style="margin-top: 10px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #c4b5fd;">${message.speakerLabel}</div>` : ""}
    <div style="margin-top: 10px; font-size: 16px; line-height: 1.45;"><strong>EN</strong> ${message.english}</div>
    <div style="margin-top: 8px; font-size: 18px; line-height: 1.45; color: #fcd34d;"><strong>HI</strong> ${message.hindi ?? ""}</div>
  `;
});
