import { create } from "zustand";

interface PopupState {
  status: "idle" | "starting" | "running" | "paused" | "stopped" | "error";
  detail: string;
  lastEnglish: string;
  lastHindi: string;
  setStatus(status: PopupState["status"], detail: string): void;
  setCaption(english: string, hindi: string): void;
}

export const usePopupStore = create<PopupState>((set) => ({
  status: "idle",
  detail: "Ready for Google Meet",
  lastEnglish: "",
  lastHindi: "",
  setStatus: (status, detail) => set({ status, detail }),
  setCaption: (lastEnglish, lastHindi) => set({ lastEnglish, lastHindi })
}));
