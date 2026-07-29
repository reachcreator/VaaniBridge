import { createBaseEvent, createEnvelope, type AudioChunkEvent, type SessionEnvelope, type SessionStateEvent } from "@vaanibridge/shared";

import { extensionEnv } from "../lib/env";
import type { OffscreenControlMessage, SessionStatusMessage } from "../lib/messages";

let audioContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;
let processor: ScriptProcessorNode | null = null;
let websocket: WebSocket | null = null;
let sequenceNumber = 0;
let sessionId = "";

function openRealtimeSocket(idToken: string | null): WebSocket {
  const socket = new WebSocket(`${extensionEnv.apiBaseUrl.replace("http", "ws")}${extensionEnv.websocketPath}`);

  socket.addEventListener("open", () => {
    if (idToken) {
      socket.send(JSON.stringify({ type: "auth", token: idToken }));
    }
  });

  socket.addEventListener("message", (event) => {
    const envelope = JSON.parse(event.data) as SessionEnvelope;
    void chrome.runtime.sendMessage(envelope.payload);

    if (envelope.payload.event_type === "tts.ready" && envelope.payload.audio_base64) {
      const audio = new Audio(`data:${envelope.payload.mime_type};base64,${envelope.payload.audio_base64}`);
      void audio.play();
    }
  });

  return socket;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

async function startCapture(streamId: string, idToken: string | null): Promise<void> {
  websocket = openRealtimeSocket(idToken);
  audioContext = new AudioContext();
  const currentAudioContext = audioContext;

  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    } as MediaTrackConstraints,
    video: false
  });

  const source = currentAudioContext.createMediaStreamSource(mediaStream);
  processor = currentAudioContext.createScriptProcessor(4096, 1, 1);
  source.connect(processor);
  processor.connect(currentAudioContext.destination);

  processor.onaudioprocess = (event) => {
    if (!websocket || websocket.readyState !== WebSocket.OPEN) {
      return;
    }

    sequenceNumber += 1;
    const channelData = event.inputBuffer.getChannelData(0);
    const pcm16 = new Int16Array(channelData.length);
    for (let index = 0; index < channelData.length; index += 1) {
      const sample = channelData[index] ?? 0;
      pcm16[index] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
    }

    const payload: AudioChunkEvent = {
      ...createBaseEvent({
        session_id: sessionId,
        segment_id: `${sessionId}-${sequenceNumber}`,
        sequence_number: sequenceNumber,
        event_type: "audio.chunk",
        source_language: "en",
        target_language: "hi"
      }),
      audio_base64: arrayBufferToBase64(pcm16.buffer),
      chunk_duration_ms: Math.round((channelData.length / currentAudioContext.sampleRate) * 1000)
    };

    websocket.send(JSON.stringify(createEnvelope(payload, "client_event")));
  };
}

async function stopCapture(): Promise<void> {
  processor?.disconnect();
  mediaStream?.getTracks().forEach((track) => track.stop());
  websocket?.close();
  await audioContext?.close();

  processor = null;
  mediaStream = null;
  websocket = null;
  audioContext = null;
  sequenceNumber = 0;
}

chrome.runtime.onMessage.addListener((message: OffscreenControlMessage, _sender, sendResponse) => {
  void (async () => {
    if (message.target !== "offscreen") {
      sendResponse({ ok: true });
      return;
    }

    if (message.command === "start") {
      sessionId = message.sessionId ?? "";
      await startCapture(message.streamId ?? "", message.idToken ?? null);
      await chrome.runtime.sendMessage({
        type: "session.status",
        status: "running",
        detail: "Capturing audio from Google Meet"
      } satisfies SessionStatusMessage);
    }

    if (message.command === "pause") {
      websocket?.send(
        JSON.stringify(
          createEnvelope(
            {
              ...createBaseEvent({
                session_id: sessionId,
                segment_id: `${sessionId}-paused`,
                sequence_number: sequenceNumber,
                event_type: "session.paused",
                source_language: "en",
                target_language: "hi"
              }),
              message: "Paused by user"
            } satisfies SessionStateEvent,
            "client_event"
          )
        )
      );
    }

    if (message.command === "stop") {
      websocket?.send(
        JSON.stringify(
          createEnvelope(
            {
              ...createBaseEvent({
                session_id: sessionId,
                segment_id: `${sessionId}-ended`,
                sequence_number: sequenceNumber,
                event_type: "session.ended",
                source_language: "en",
                target_language: "hi"
              }),
              message: "Stopped by user"
            } satisfies SessionStateEvent,
            "client_event"
          )
        )
      );
      await stopCapture();
    }

    sendResponse({ ok: true });
  })();

  return true;
});
