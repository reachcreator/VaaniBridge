export const SARVAM_TEMPORARY_DELAY_MESSAGE = "Translation temporarily delayed";

export const SARVAM_TTS_BULBUL_V3_SPEAKERS = new Set([
  "ishita", "amartya", "pavithra", "saumya", "arjun", "madhur", "shreya", "sagar"
]);

export function isMaleSpeaker(speaker: string): boolean {
  return ["amartya", "arjun", "sagar", "madhur"].includes(speaker.toLowerCase());
}

export function isFemaleSpeaker(speaker: string): boolean {
  return ["ishita", "pavithra", "saumya", "shreya"].includes(speaker.toLowerCase());
}
