import type { RealtimeEvent } from "@vaanibridge/shared";

import { getFirebaseIdToken } from "../lib/auth";
import type { OffscreenControlMessage, RuntimeMessage } from "../lib/messages";

let activeSessionId: string | null = null;

async function persistPopupState(partial: {
  status?: "idle" | "starting" | "running" | "paused" | "stopped" | "error";
  detail?: string;
  lastSpeakerLabel?: string;
  lastEnglish?: string;
  lastHindi?: string;
}): Promise<void> {
  await chrome.storage.local.set({
    ...(partial.status ? { popupStatus: partial.status } : {}),
    ...(partial.detail ? { popupDetail: partial.detail } : {}),
    ...(partial.lastSpeakerLabel !== undefined ? { popupLastSpeakerLabel: partial.lastSpeakerLabel } : {}),
    ...(partial.lastEnglish !== undefined ? { popupLastEnglish: partial.lastEnglish } : {}),
    ...(partial.lastHindi !== undefined ? { popupLastHindi: partial.lastHindi } : {})
  });
}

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

async function stopExistingSession(): Promise<void> {
  if (!activeSessionId) {
    return;
  }

  await chrome.runtime.sendMessage({
    target: "offscreen",
    command: "stop",
    sessionId: activeSessionId
  } satisfies OffscreenControlMessage);

  activeSessionId = null;
}

async function ensureTabIsNotAlreadyCaptured(tabId: number): Promise<void> {
  const capturedTabs = await new Promise<chrome.tabCapture.CaptureInfo[]>((resolve) => {
    chrome.tabCapture.getCapturedTabs((entries) => {
      resolve(entries ?? []);
    });
  });
  const conflictingCapture = capturedTabs.find((entry) => entry.tabId === tabId && (entry.status === "active" || entry.status === "pending"));

  if (conflictingCapture) {
    throw new Error(
      "This Google Meet tab is already being captured by Chrome. Stop any screen share or previous VaaniBridge session, then try again."
    );
  }
}

async function notifyPopup(message: RuntimeMessage): Promise<void> {
  if (message.type === "session.status") {
    await persistPopupState({
      status: message.status,
      detail: message.detail
    });
  }

  if (message.type === "overlay.caption") {
    await persistPopupState({
      lastSpeakerLabel: message.speakerLabel ?? "",
      lastEnglish: message.english,
      lastHindi: message.hindi ?? ""
    });
  }

  try {
    await chrome.runtime.sendMessage(message);
  } catch (error) {
    if (error instanceof Error && error.message.includes("Receiving end does not exist")) {
      return;
    }

    throw error;
  }
}

async function notifyCaption(english: string, hindi = "", speakerLabel = ""): Promise<void> {
  await notifyPopup({
    type: "overlay.caption",
    english,
    ...(speakerLabel ? { speakerLabel } : {}),
    ...(hindi ? { hindi } : {})
  });
}

async function sendToContent(tabId: number, event: RealtimeEvent): Promise<void> {
  if (event.event_type === "transcript.final") {
    await notifyCaption(event.text, "", event.speaker_label ?? "");
    try {
      await chrome.tabs.sendMessage(tabId, {
        type: "overlay.caption",
        english: event.text,
        ...(event.speaker_label ? { speakerLabel: event.speaker_label } : {}),
        latencyLabel: `${event.sequence_number}`
      });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("Receiving end does not exist")) {
        throw error;
      }
    }
  }

  if (event.event_type === "translation.final") {
    await notifyCaption(event.original_text, event.translated_text, event.speaker_label ?? "");
    try {
      await chrome.tabs.sendMessage(tabId, {
        type: "overlay.caption",
        english: event.original_text,
        hindi: event.translated_text,
        ...(event.speaker_label ? { speakerLabel: event.speaker_label } : {}),
        latencyLabel: `${event.sequence_number}`
      });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("Receiving end does not exist")) {
        throw error;
      }
    }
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
        await stopExistingSession();
        await ensureTabIsNotAlreadyCaptured(tab.id!);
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
        await persistPopupState({
          status: "starting",
          detail: "Starting secure audio capture",
          lastSpeakerLabel: "",
          lastEnglish: "",
          lastHindi: ""
        });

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
        activeSessionId = null;
        await notifyPopup({ type: "session.status", status: "stopped", detail: "Translation stopped" });
      }

      if (isRealtimeEvent(message)) {
        if (message.event_type === "session.error") {
          const isNonBlocking = message.code === "TRANSLATION_DELAYED";
          await notifyPopup({
            type: "session.status",
            status: isNonBlocking ? "running" : "error",
            detail: message.message
          });
        }

        if (message.event_type === "session.started") {
          await notifyPopup({
            type: "session.status",
            status: "running",
            detail: "Listening for meeting audio"
          });
        }

        if (message.event_type === "session.ended") {
          activeSessionId = null;
          await notifyPopup({
            type: "session.status",
            status: "stopped",
            detail: "Translation stopped"
          });
        }

        if (message.event_type === "tts.ready" && message.fallback_message) {
          await notifyPopup({
            type: "session.status",
            status: "running",
            detail: message.fallback_message
          });
        }

        const tab = await getActiveMeetTab();
        await sendToContent(tab.id!, message);
      }

      // Forward TTS playing status to the Meet tab overlay
      if (typeof message === "object" && message !== null && (message as { type?: string }).type === "tts.status") {
        const tab = await getActiveMeetTab();
        try {
          await chrome.tabs.sendMessage(tab.id!, message);
        } catch (error) {
          if (!(error instanceof Error) || !error.message.includes("Receiving end does not exist")) {
            throw error;
          }
        }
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
