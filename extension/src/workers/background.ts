import type { RealtimeEvent } from "@vaanibridge/shared";

import { getFirebaseIdToken } from "../lib/auth";
import type { OffscreenControlMessage, RuntimeMessage } from "../lib/messages";

let activeSessionId: string | null = null;

async function ensureOffscreenDocument(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK, chrome.offscreen.Reason.USER_MEDIA],
    justification: "Process tab audio and play translated Hindi locally."
  });
}

async function getActiveMeetTab(): Promise<chrome.tabs.Tab> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith("https://meet.google.com/")) {
    throw new Error("Open an active Google Meet tab before starting translation.");
  }

  return tab;
}

async function notifyPopup(message: RuntimeMessage): Promise<void> {
  await chrome.runtime.sendMessage(message);
}

async function sendToContent(tabId: number, event: RealtimeEvent): Promise<void> {
  if (event.event_type === "transcript.final") {
    await chrome.tabs.sendMessage(tabId, {
      type: "overlay.caption",
      english: event.text,
      latencyLabel: `${event.sequence_number}`
    });
  }

  if (event.event_type === "translation.final") {
    await chrome.tabs.sendMessage(tabId, {
      type: "overlay.caption",
      english: event.original_text,
      hindi: event.translated_text,
      latencyLabel: `${event.sequence_number}`
    });
  }
}

function isRealtimeEvent(message: unknown): message is RealtimeEvent {
  return typeof message === "object" && message !== null && "event_type" in message;
}

function isPopupCommand(message: unknown): message is Extract<RuntimeMessage, { type: "session.start" | "session.pause" | "session.stop" }> {
  return typeof message === "object"
    && message !== null
    && "type" in message
    && typeof (message as { type?: string }).type === "string"
    && ["session.start", "session.pause", "session.stop"].includes((message as { type: string }).type);
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage | RealtimeEvent | OffscreenControlMessage, _sender, sendResponse) => {
  void (async () => {
    try {
      if (isPopupCommand(message) && message.type === "session.start") {
        await ensureOffscreenDocument();
        const tab = await getActiveMeetTab();
        const token = await getFirebaseIdToken();
        activeSessionId = crypto.randomUUID();

        const streamId = await new Promise<string>((resolve, reject) => {
          chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (capturedStreamId) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
              return;
            }

            if (!capturedStreamId) {
              reject(new Error("Chrome did not return a tab capture stream ID."));
              return;
            }

            resolve(capturedStreamId);
          });
        });
        await chrome.runtime.sendMessage({
          type: "session.status",
          status: "starting",
          detail: "Starting secure audio capture"
        } satisfies RuntimeMessage);

        await chrome.runtime.sendMessage({
          target: "offscreen",
          command: "start",
          sessionId: activeSessionId,
          tabId: tab.id!,
          streamId,
          idToken: token
        } satisfies OffscreenControlMessage);
      }

      if (isPopupCommand(message) && message.type === "session.pause") {
        await chrome.runtime.sendMessage({ target: "offscreen", command: "pause", sessionId: activeSessionId } satisfies OffscreenControlMessage);
        await notifyPopup({ type: "session.status", status: "paused", detail: "Translation paused" });
      }

      if (isPopupCommand(message) && message.type === "session.stop") {
        await chrome.runtime.sendMessage({ target: "offscreen", command: "stop", sessionId: activeSessionId } satisfies OffscreenControlMessage);
        await notifyPopup({ type: "session.status", status: "stopped", detail: "Translation stopped" });
      }

      if (isRealtimeEvent(message)) {
        const tab = await getActiveMeetTab();
        await sendToContent(tab.id!, message);
      }

      sendResponse({ ok: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown extension failure";
      await notifyPopup({ type: "session.status", status: "error", detail });
      sendResponse({ ok: false, detail });
    }
  })();

  return true;
});
