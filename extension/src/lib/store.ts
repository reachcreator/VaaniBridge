import { create } from "zustand";

interface PopupState {
  status: "idle" | "starting" | "running" | "paused" | "stopped" | "error";
  detail: string;
  lastSpeakerLabel: string;
  lastEnglish: string;
  lastHindi: string;
  setStatus(status: PopupState["status"], detail: string): void;
  setCaption(speakerLabel: string, english: string, hindi: string): void;
}

export const usePopupStore = create<PopupState>((set) => ({
  status: "idle",
  detail: "Ready for Google Meet",
  lastSpeakerLabel: "",
  lastEnglish: "",
  lastHindi: "",
  setStatus: (status, detail) => set({ status, detail }),
  setCaption: (lastSpeakerLabel, lastEnglish, lastHindi) => set({ lastSpeakerLabel, lastEnglish, lastHindi })
}));
