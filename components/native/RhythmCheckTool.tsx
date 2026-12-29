"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UiStrings } from "@/lib/ui-strings";

import { siteEvent } from "@/lib/site-events";

/** The read-aloud passage (same wording for every reading, per the plan). */
const PASSAGE =
  "Maya packed three notebooks and a warm coat before the early train. At the station, she checked the departure board twice, bought a paper cup of coffee, and found a quiet window seat. Outside, the rain moved steadily across the fields while the carriage filled with soft conversation and the smell of toast.";
const PASSAGE_WORDS = PASSAGE.split(/\s+/).filter(Boolean).length;
const MAX_RECORD_SECONDS = 30;
const FRAME_SECONDS = 0.02; // analysis hop
const MIN_PAUSE_SECONDS = 0.18;

type ToolState = "idle" | "recording" | "working" | "success" | "error";

interface Metrics {
  durationSec: number;
  speakingSec: number;
  pauseCount: number;
  pauseSec: number;
  wpm: number;
  wordCount: number;
  stressCount: number;
  meanInterval: number;
  regularity: number;
  envelope: number[]; // 0..1, one value per drawn bar
  marks: boolean[]; // stressed peaks aligned with envelope
}

interface Analysis {
  channel: Float32Array;
  sampleRate: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

function movingAverage(values: number[], width: number): number[] {
  return values.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - width); j <= Math.min(values.length - 1, i + width); j++) {
      sum += values[j];
      n++;
    }
    return sum / n;
  });
}

function analyze(channel: Float32Array, sampleRate: number, fromPassage: boolean): Metrics {
  const hop = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const frameCount = Math.max(0, Math.floor(channel.length / hop));
  const durationSec = channel.length / sampleRate;
  const empty: Metrics = {
    durationSec, speakingSec: 0, pauseCount: 0, pauseSec: 0, wpm: 0, wordCount: 0,
    stressCount: 0, meanInterval: 0, regularity: 0, envelope: [], marks: [],
  };
  if (frameCount === 0) return empty;

  const rms: number[] = new Array(frameCount);
  let peak = 0;
  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    const start = f * hop;
    for (let i = start; i < start + hop; i++) sum += channel[i] * channel[i];
    const r = Math.sqrt(sum / hop);
    rms[f] = r;
    if (r > peak) peak = r;
  }
  if (peak <= 0) return empty;

  const smooth = movingAverage(rms, 2);
  const threshold = Math.max(0.06 * peak, 0.015);
  const voiced = smooth.map((v) => v >= threshold);

  // Interior silence: between the first and last voiced frame.
  let firstVoiced = voiced.indexOf(true);
  let lastVoiced = voiced.lastIndexOf(true);
  if (firstVoiced < 0) { firstVoiced = 0; lastVoiced = -1; }

  const frameSec = hop / sampleRate;
  let pauseCount = 0;
  let pauseSec = 0;
  let runStart = -1;
  for (let f = firstVoiced; f <= lastVoiced; f++) {
    const silent = !voiced[f];
    if (silent && runStart < 0) runStart = f;
    if ((!silent || f === lastVoiced) && runStart >= 0) {
      const end = silent ? f + 1 : f;
      const runSec = (end - runStart) * frameSec;
      if (runSec >= MIN_PAUSE_SECONDS) { pauseCount++; pauseSec += runSec; }
      runStart = -1;
    }
  }
  let speakingFrames = 0;
  for (let f = firstVoiced; f <= lastVoiced; f++) if (voiced[f]) speakingFrames++;
  const speakingSec = speakingFrames * frameSec;

  // Stress landmarks: local maxima of the smoothed envelope inside speech.
  const speechMean = speakingFrames > 0
    ? smooth.reduce((a, v, f) => (voiced[f] ? a + v : a), 0) / speakingFrames
    : 0;
  const marks: number[] = [];
  let lastMarkFrame = -Infinity;
  for (let f = firstVoiced; f <= lastVoiced; f++) {
    if (!voiced[f]) continue;
    const isPeak = (f === 0 || smooth[f] >= smooth[f - 1]) && (f === frameCount - 1 || smooth[f] >= smooth[f + 1]);
    const minGap = Math.round(0.15 / frameSec);
    if (isPeak && smooth[f] >= 0.55 * speechMean && f - lastMarkFrame >= minGap) {
      marks.push(f);
      lastMarkFrame = f;
    }
  }
  const intervals: number[] = [];
  for (let i = 1; i < marks.length; i++) intervals.push((marks[i] - marks[i - 1]) * frameSec);
  const meanInterval = intervals.length
    ? intervals.reduce((a, b) => a + b, 0) / intervals.length
    : 0;
  const variance = intervals.length
    ? intervals.reduce((a, b) => a + (b - meanInterval) * (b - meanInterval), 0) / intervals.length
    : 0;
  const regularity = meanInterval > 0 ? Math.sqrt(variance) / meanInterval : 0;

  // Syllable-group estimate for imported clips (wording unknown).
  const syllables = marks.length > 0 ? marks.length : Math.round(speakingSec * 4);
  const wordCount = fromPassage ? PASSAGE_WORDS : Math.max(0, Math.round(syllables / 1.45));
  const wpm = speakingSec > 0.2 ? Math.round(wordCount / (speakingSec / 60)) : 0;

  // Drawn envelope: downsample to about 160 bars.
  const bars = Math.min(160, Math.max(24, frameCount));
  const perBar = frameCount / bars;
  const envelope: number[] = [];
  const barMarks: boolean[] = [];
  for (let b = 0; b < bars; b++) {
    let maxV = 0;
    const from = Math.floor(b * perBar);
    const to = Math.min(frameCount, Math.floor((b + 1) * perBar));
    for (let f = from; f < to; f++) if (rms[f] > maxV) maxV = rms[f];
    envelope.push(clamp01(maxV / peak));
    const barStartSec = (from * hop) / sampleRate;
    barMarks.push(marks.some((m) => Math.abs((m * hop) / sampleRate - barStartSec) < perBar * hop / sampleRate));
  }
  return { durationSec, speakingSec, pauseCount, pauseSec, wpm, wordCount, stressCount: marks.length, meanInterval, regularity, envelope, marks: barMarks };
}

async function decodeClip(file: Blob): Promise<Analysis | null> {
  const ctx = new AudioContext();
  try {
    const bytes = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(bytes.slice(0));
    return { channel: buffer.getChannelData(0), sampleRate: buffer.sampleRate };
  } catch {
    return null;
  } finally {
    void ctx.close();
  }
}

export default function RhythmCheckTool({ t }: { t: UiStrings }) {
  const [state, setState] = useState<ToolState>("idle");
  const [status, setStatus] = useState(t.statusIdle);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Metrics | null>(null);
  const [fromPassage, setFromPassage] = useState(true);
  const [clipUrl, setClipUrl] = useState("");
  const [clipName, setClipName] = useState("");
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [clipDuration, setClipDuration] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string>("");

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
  }, []);

  useEffect(() => () => {
    stopTracks();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
  }, [stopTracks]);

  const showError = useCallback((message: string) => {
    setState("error");
    setError(message);
    setStatus(t.statusError);
  }, [t.statusError]);

  const finishAnalysis = useCallback((channel: Float32Array, sampleRate: number, passage: boolean) => {
    const metrics = analyze(channel, sampleRate, passage);
    setResult(metrics);
    setFromPassage(passage);
    setState("success");
    setStatus(t.statusDone);
  }, [t.statusDone]);

  const handleBlob = useCallback(async (blob: Blob, name: string, passage: boolean) => {
    setState("working");
    setStatus(t.statusWorking);
    setError("");
    setResult(null);
    const analysis = await decodeClip(blob);
    if (!analysis) { siteEvent("task_failed", { stage: "decode" }); showError(t.decodeFailed); return; }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(blob);
    objectUrlRef.current = url;
    setClipUrl(url);
    setClipName(name);
    setPlaying(false);
    setPosition(0);
    finishAnalysis(analysis.channel, analysis.sampleRate, passage);
  }, [finishAnalysis, showError, t.decodeFailed, t.statusWorking]);

  const onFileChosen = useCallback((file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const ok = /audio\/(wav|x-wav|wave|mpeg|mp3)/i.test(file.type) || /\.(wav|mp3)$/.test(lower);
    if (!ok) {
      siteEvent("clip_rejected", { reason: "unsupported_file_type" });
      showError(t.badFileType);
      return;
    }
    void handleBlob(file, file.name, false);
  }, [handleBlob, showError, t.badFileType]);

  const startRecording = useCallback(async () => {
    setError("");
    if (result) siteEvent("retake_start");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      showError(t.micUnsupported);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        stopTracks();
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        void handleBlob(blob, "recording", true);
      };
      recorder.start();
      setState("recording");
      setStatus(t.statusRecording);
      timerRef.current = window.setTimeout(() => {
        if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      }, MAX_RECORD_SECONDS * 1000);
    } catch {
      stopTracks();
      showError(t.micDenied);
    }
  }, [handleBlob, showError, stopTracks, result, t.micDenied, t.micUnsupported, t.statusRecording]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    else stopTracks();
  }, [stopTracks]);

  const clearAll = useCallback(() => {
    stopTracks();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = "";
    if (fileInputRef.current) fileInputRef.current.value = "";
    setClipUrl(""); setClipName(""); setResult(null); setPlaying(false);
    setPosition(0); setError("");
    setState("idle");
    setStatus(t.statusIdle);
  }, [stopTracks, t.statusIdle]);

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !clipUrl) return;
    if (audio.paused) { siteEvent("listen_answered"); void audio.play(); } else { audio.pause(); }
  }, [clipUrl]);

  const seek = useCallback((value: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    audio.currentTime = value;
    setPosition(value);
  }, []);

  const statusLine = useMemo(() => {
    if (state === "working") return t.statusWorking;
    return status;
  }, [state, status, t.statusWorking]);

  const fmt = (sec: number) => {
    const whole = Math.floor(sec);
    const tenths = Math.floor((sec - whole) * 10);
    return `${whole}:${String(tenths)}${clipDuration ? "" : ""}`;
  };

  return (
    <section id="tool" data-tool data-state={state} data-capability="speech-rhythm-check" data-operation="measure" aria-label={t.toolHeading} className="at-workbench">
      <div className="at-workbench-inner">
        <div className="at-passage">
          <h2 className="at-passage-title">{t.passageLabel}</h2>
          <p className="at-passage-text" data-passage>{PASSAGE}</p>
        </div>

        <div className="at-controls">
          <button
            type="button"
            className={state === "recording" ? "at-btn-primary at-recording" : "at-btn-primary"}
            onClick={state === "recording" ? stopRecording : startRecording}
            aria-pressed={state === "recording"}
          >
            <span className="at-btn-dot" aria-hidden="true" />
            {state === "recording" ? t.stopRecording : t.record}
          </button>

          <details className="at-import ss-tool-more">
            <summary>{t.moreOptions}</summary>
            <span className="at-import-label">{t.importLabel}</span>
            <label className="at-filezone" htmlFor="clip-file">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="at-filezone-icon">
                <path d="M12 3v12m0 0 4-4m-4 4-4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span className="at-filezone-text">{t.importHint}</span>
              <span className="at-filezone-btn">{t.chooseFile}</span>
            </label>
            <input
              ref={fileInputRef}
              id="clip-file"
              data-tool-input="clip"
              type="file"
              accept=".wav,.mp3,audio/wav,audio/mpeg"
              className="at-file-input"
              onChange={(e) => onFileChosen(e.target.files?.[0])}
            />
          </details>
        </div>

        <div className="at-status" role="status" aria-live="polite" data-status={state}>
          {statusLine}
        </div>

        {state === "error" && (
          <p className="at-error" role="alert">{error}</p>
        )}

        {state === "success" && result && (
          <div className="at-result" data-tool-output>
            <h3 className="at-result-title">{t.resultTitle}</h3>
            <dl className="at-readouts">
              <div className="at-readout">
                <dt>{t.wordsPerMinute} <span className="at-measured">{t.measured}</span></dt>
                <dd>{result.wpm}<span className="at-unit"> {t.perMinute}</span></dd>
              </div>
              <div className="at-readout">
                <dt>{t.pauses} <span className="at-measured">{t.measured}</span></dt>
                <dd>{result.pauseCount}<span className="at-unit"> · {round1(result.pauseSec)} {t.seconds}</span></dd>
              </div>
              <div className="at-readout">
                <dt>{t.stressedTiming} <span className="at-measured">{t.measured}</span></dt>
                <dd>
                  {result.meanInterval > 0 ? `${round1(result.meanInterval)} ${t.seconds}` : "—"}
                  <span className="at-unit">
                    {" "}· {t.stressLandmarks} {result.stressCount} · {t.regularity} {result.regularity > 0 ? round1(result.regularity * 100) / 100 : "—"}
                  </span>
                </dd>
              </div>
            </dl>
            {!fromPassage && <p className="at-note">{t.importEstimateNote}</p>}

            <figure className="at-strip" aria-label="Rhythm strip of your clip">
              <svg viewBox="0 0 320 56" preserveAspectRatio="none" className="at-strip-svg" role="img">
                {result.envelope.map((v, i) => {
                  const x = (i / result.envelope.length) * 320;
                  const w = 320 / result.envelope.length - 1;
                  const h = Math.max(2, v * 52);
                  return (
                    <rect
                      key={i}
                      x={x}
                      y={54 - h}
                      width={Math.max(1, w)}
                      height={h}
                      rx={1}
                      className={result.marks[i] ? "at-strip-mark" : "at-strip-bar"}
                    />
                  );
                })}
              </svg>
              <figcaption className="at-strip-caption">
                {t.clipDuration} {fmt(result.durationSec)} · {t.speakingTime} {fmt(result.speakingSec)}
              </figcaption>
            </figure>

            <div className="at-player">
              <button
                type="button"
                className="at-play"
                data-action="playback"
                onClick={togglePlayback}
                aria-label={playing ? t.playbackPause : t.playbackPlay}
              >
                {playing ? t.playbackPause : t.playbackPlay}
              </button>
              <input
                className="at-seek"
                type="range"
                min={0}
                max={Math.max(0.1, clipDuration || result.durationSec)}
                step={0.05}
                value={Math.min(position, clipDuration || result.durationSec)}
                onChange={(e) => seek(Number(e.target.value))}
                aria-label={t.seekLabel}
              />
              <span className="at-time">{fmt(position)} / {fmt(clipDuration || result.durationSec)}</span>
              {clipUrl && (
                <audio
                  ref={audioRef}
                  src={clipUrl}
                  preload="metadata"
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => { setPlaying(false); setPosition(0); }}
                  onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
                  onLoadedMetadata={(e) => setClipDuration(e.currentTarget.duration || result.durationSec)}
                />
              )}
            </div>

            <div className="at-result-actions">
              <span className="at-clip-name">{clipName || t.nothingYet}</span>
              <button type="button" className="at-quiet" onClick={clearAll}>{t.deleteClip}</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
