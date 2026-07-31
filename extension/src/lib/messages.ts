export type ExtensionCommand =
  | { type: "auth.signIn" }
  | { type: "auth.signOut" }
  | { type: "session.start" }
  | { type: "session.pause" }
  | { type: "session.stop" };

export interface OffscreenControlMessage {
  target: "offscreen";
  command: "start" | "pause" | "stop";
  sessionId?: string | null;
  tabId?: number;
  streamId?: string;
  idToken?: string | null;
}

export interface OverlayCaptionMessage {
  type: "overlay.caption";
  english: string;
  hindi?: string;
  speakerLabel?: string;
  latencyLabel?: string;
}

export interface SessionStatusMessage {
  type: "session.status";
  status: "idle" | "starting" | "running" | "paused" | "stopped" | "error";
  detail: string;
}

export interface TtsStatusMessage {
  type: "tts.status";
  playing: boolean;
}

export type RuntimeMessage = ExtensionCommand | OverlayCaptionMessage | SessionStatusMessage | TtsStatusMessage;
