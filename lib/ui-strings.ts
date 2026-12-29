// The words the site's own code writes, in every language the site serves.
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here. A component never writes a sentence inline.

/** Every string the site's code uses, in the primary language. */
const primary = {
  toolHeading: "30-second speech check",
  toolLead: "Read the passage aloud, or import a WAV or MP3 clip. Everything is measured in your browser.",
  passageLabel: "Read this passage aloud",
  record: "Record my speech",
  stopRecording: "Stop recording",
  importLabel: "Prefer a saved clip?",
  moreOptions: "More options",
  importHint: "Import WAV or MP3",
  chooseFile: "Choose file",
  statusIdle: "Record up to 30 seconds. Nothing leaves your browser.",
  statusRecording: "Recording. Read the passage naturally, then stop when you finish.",
  statusWorking: "Measuring pace, pauses and stressed-word timing in your browser.",
  statusDone: "Measured. Your timing figures are below the passage.",
  statusError: "That did not work. Nothing was uploaded; you can try again in place.",
  playbackPlay: "Play",
  playbackPause: "Pause",
  playbackLabel: "Play or pause your clip",
  seekLabel: "Seek within your clip",
  deleteClip: "Delete clip and result",
  micDenied: "Microphone access was refused. You can import a WAV or MP3 file instead, or allow the microphone in your browser settings and record again.",
  micUnsupported: "This browser could not open the microphone. You can import a WAV or MP3 file instead.",
  badFileType: "Accent Test reads WAV or MP3 files. That file is neither, so nothing was analysed.",
  decodeFailed: "That file could not be decoded as audio. Try exporting it as a WAV or MP3 and choose it again.",
  resultTitle: "Your measured figures",
  measured: "Measured",
  wordsPerMinute: "Words per minute",
  pauses: "Pauses",
  pauseTime: "Total pause time",
  stressedTiming: "Stressed-word timing",
  stressLandmarks: "Stress landmarks",
  meanInterval: "Mean interval between stress landmarks",
  regularity: "Interval regularity (lower is steadier)",
  clipDuration: "Clip length",
  speakingTime: "Speaking time",
  importEstimateNote: "Words per minute for an imported clip is estimated from syllable-group peaks in the signal, since the file's wording is unknown.",
  seconds: "s",
  perMinute: "wpm",
  nothingYet: "No clip yet.",
  closingCta: "Measure my speech again",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

const translations: Record<string, Partial<UiStrings>> = {};

export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
