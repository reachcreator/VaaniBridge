import {
  createBaseEvent,
  createEnvelope,
  type SessionEnvelope,
  type SessionStateEvent,
  type TtsReadyEvent
} from "@vaanibridge/shared";

import { extensionEnv } from "../lib/env";
import type { OffscreenControlMessage, SessionStatusMessage } from "../lib/messages";

let audioContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;
let processor: ScriptProcessorNode | null = null;
let websocket: WebSocket | null = null;
let sequenceNumber = 0;
let sessionId = "";
let currentAudio: HTMLAudioElement | null = null;
let processingPlayback = false;
const playbackQueue: TtsReadyEvent[] = [];
const seenPlaybackSegments = new Set<string>();

// Sequential message processing queue — prevents stop/start race conditions
let messageQueue = Promise.resolve();

interface SocketConnection {
  socket: WebSocket;
  authReady: Promise<void>;
}

interface AuthSocketMessage {
  type: "auth.ok" | "auth.error";
  detail?: string;
}

function isAuthSocketMessage(payload: SessionEnvelope | AuthSocketMessage): payload is AuthSocketMessage {
  return "type" in payload && (payload.type === "auth.ok" || payload.type === "auth.error");
}

function openRealtimeSocket(idToken: string | null): SocketConnection {
  const socket = new WebSocket(`${extensionEnv.apiBaseUrl.replace("http", "ws")}${extensionEnv.websocketPath}`);
  let resolveAuth: (() => void) | null = null;
  let rejectAuth: ((reason?: Error) => void) | null = null;
  const authReady = new Promise<void>((resolve, reject) => {
    resolveAuth = resolve;
    rejectAuth = reject;
  });

  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({ type: "auth", token: idToken ?? null }));
  });

  socket.addEventListener("message", (event) => {
    const payload = JSON.parse(event.data) as SessionEnvelope | AuthSocketMessage;

    if (isAuthSocketMessage(payload)) {
      if (payload.type === "auth.ok") {
        resolveAuth?.();
        return;
      }
      rejectAuth?.(new Error(payload.detail ?? "Authentication failed."));
      void chrome.runtime.sendMessage({
        type: "session.status",
        status: "error",
        detail: payload.detail ?? "Authentication failed."
      } satisfies SessionStatusMessage);
      return;
    }

    const envelope = payload;
    void chrome.runtime.sendMessage(envelope.payload);

    if (envelope.payload.event_type === "tts.ready") {
      enqueuePlayback(envelope.payload);
    }
  });

  socket.addEventListener("close", () => {
    rejectAuth?.(new Error("Realtime connection closed."));
  });

  socket.addEventListener("error", () => {
    rejectAuth?.(new Error("Realtime connection error."));
  });

  return { socket, authReady };
}

function enqueuePlayback(event: TtsReadyEvent): void {
  if (event.session_id !== sessionId || seenPlaybackSegments.has(event.segment_id)) {
    return;
  }
  seenPlaybackSegments.add(event.segment_id);
  playbackQueue.push(event);
  void processPlaybackQueue();
}

async function processPlaybackQueue(): Promise<void> {
  if (processingPlayback) return;
  processingPlayback = true;
  try {
    while (playbackQueue.length > 0) {
      const event = playbackQueue.shift();
      if (!event) continue;
      void chrome.runtime.sendMessage({ type: "tts.status", playing: true });
      try {
        if (event.playback_mode === "browser" || !event.audio_base64) {
          await speakWithBrowserTts(event.translated_text);
        } else {
          try {
            await playAudioClip(event.audio_base64, event.mime_type);
          } catch {
            // Audio playback failed — fall back to browser TTS
            await speakWithBrowserTts(event.translated_text);
          }
        }
      } finally {
        void chrome.runtime.sendMessage({ type: "tts.status", playing: false });
      }
    }
  } finally {
    processingPlayback = false;
  }
}

function detectAudioMime(base64: string): string {
  try {
    // Decode first 12 bytes to detect format
    const raw = atob(base64.slice(0, 16));
    if (raw.startsWith("RIFF") && raw.slice(8, 12) === "WAVE") return "audio/wav";
    if (raw.charCodeAt(0) === 0x49 && raw.charCodeAt(1) === 0x44 && raw.charCodeAt(2) === 0x33) return "audio/mpeg"; // ID3
    const firstByte = raw.charCodeAt(0);
    if ((firstByte & 0xff) === 0xff) return "audio/mpeg"; // MP3 frame sync
    return "audio/mpeg";
  } catch {
    return "audio/mpeg";
  }
}

async function playAudioClip(base64Audio: string, mimeType?: string): Promise<void> {
  const mime = mimeType ?? detectAudioMime(base64Audio);
  const source = `data:${mime};base64,${base64Audio}`;
  await new Promise<void>((resolve, reject) => {
    const audio = new Audio(source);
    currentAudio = audio;
    audio.addEventListener("ended", () => { currentAudio = null; resolve(); }, { once: true });
    audio.addEventListener("error", () => { currentAudio = null; reject(new Error("Audio playback failed.")); }, { once: true });
    void audio.play().catch((error) => {
      currentAudio = null;
      reject(error instanceof Error ? error : new Error("Audio playback failed."));
    });
  });
}

async function speakWithBrowserTts(text: string): Promise<void> {
  if (!chrome.tts?.speak) {
    throw new Error("Browser TTS is unavailable in this extension context.");
  }

  await new Promise<void>((resolve, reject) => {
    void chrome.tts.speak(text, {
      lang: "hi-IN", rate: 1, enqueue: false,
      onEvent: (event) => {
        if (event.type === "end" || event.type === "cancelled" || event.type === "interrupted") { resolve(); return; }
        if (event.type === "error") { reject(new Error(event.errorMessage ?? "Browser TTS failed.")); }
      }
    });
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function stopCaptureInternal(): Promise<void> {
  playbackQueue.length = 0;
  seenPlaybackSegments.clear();
  currentAudio?.pause();
  currentAudio = null;
  if (chrome.tts?.stop) {
    chrome.tts.stop();
  }
  processor?.disconnect();
  mediaStream?.getTracks().forEach((track) => track.stop());
  websocket?.close();
  await audioContext?.close();
  processor = null;
  mediaStream = null;
  websocket = null;
  audioContext = null;
  sequenceNumber = 0;
  processingPlayback = false;
}

async function startCapture(streamId: string, idToken: string | null): Promise<void> {
  // Always clean up previous session first
  await stopCaptureInternal();

  const connection = openRealtimeSocket(idToken);
  websocket = connection.socket;
  await connection.authReady;

  audioContext = new AudioContext();
  const ctx = audioContext;

  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } } as MediaTrackConstraints,
    video: false
  });

  const source = ctx.createMediaStreamSource(mediaStream);
  processor = ctx.createScriptProcessor(4096, 1, 1);
  source.connect(processor);
  processor.connect(ctx.destination);

  processor.onaudioprocess = (event) => {
    if (!websocket || websocket.readyState !== WebSocket.OPEN) return;
    sequenceNumber += 1;
    const channelData = event.inputBuffer.getChannelData(0);
    const pcm16 = new Int16Array(channelData.length);
    for (let i = 0; i < channelData.length; i++) {
      pcm16[i] = Math.max(-1, Math.min(1, channelData[i] ?? 0)) * 0x7fff;
    }
    websocket.send(JSON.stringify(createEnvelope({
      ...createBaseEvent({
        session_id: sessionId,
        segment_id: `${sessionId}-${sequenceNumber}`,
        sequence_number: sequenceNumber,
        event_type: "audio.chunk",
        source_language: "en",
        target_language: "hi"
      }),
      audio_base64: arrayBufferToBase64(pcm16.buffer),
      chunk_duration_ms: Math.round((channelData.length / ctx.sampleRate) * 1000),
      sample_rate_hz: ctx.sampleRate
    }, "client_event")));
  };
}

async function handleStop(): Promise<void> {
  if (websocket && websocket.readyState === WebSocket.OPEN) {
    websocket.send(JSON.stringify(createEnvelope({
      ...createBaseEvent({
        session_id: sessionId, segment_id: `${sessionId}-ended`, sequence_number: sequenceNumber,
        event_type: "session.ended", source_language: "en", target_language: "hi"
      }),
      message: "Stopped by user"
    } satisfies SessionStateEvent, "client_event")));
  }
  await stopCaptureInternal();
}

async function handleStart(streamId: string, idToken: string | null, newSessionId: string): Promise<void> {
  sessionId = newSessionId;
  playbackQueue.length = 0;
  seenPlaybackSegments.clear();
  await startCapture(streamId, idToken);
  await chrome.runtime.sendMessage({
    type: "session.status", status: "running", detail: "Capturing audio from Google Meet"
  } satisfies SessionStatusMessage);
}

// Sequential message processor — prevents stop/start race
chrome.runtime.onMessage.addListener((message: OffscreenControlMessage, _sender, sendResponse) => {
  messageQueue = messageQueue.then(async () => {
    try {
      if (message.target !== "offscreen") { sendResponse({ ok: true }); return; }
      if (message.command === "start") {
        await handleStart(message.streamId ?? "", message.idToken ?? null, message.sessionId ?? "");
      }
      if (message.command === "pause") {
        websocket?.send(JSON.stringify(createEnvelope({
          ...createBaseEvent({
            session_id: sessionId, segment_id: `${sessionId}-paused`, sequence_number: sequenceNumber,
            event_type: "session.paused", source_language: "en", target_language: "hi"
          }),
          message: "Paused by user"
        } satisfies SessionStateEvent, "client_event")));
      }
      if (message.command === "stop") {
        await handleStop();
      }
      sendResponse({ ok: true });
    } catch (error: unknown) {
      await chrome.runtime.sendMessage({
        type: "session.status", status: "error",
        detail: error instanceof Error ? error.message : "Failed to process command."
      } satisfies SessionStatusMessage);
      sendResponse({ ok: false });
    }
  }).catch(() => { sendResponse({ ok: false }); });
  return true;
});
