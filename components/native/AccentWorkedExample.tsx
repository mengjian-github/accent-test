"use client";

import { useState } from "react";

type WorkedNotes = {
  vowel: string;
  rhoticity: string;
  stress: string;
};

const EXAMPLE_NOTES: WorkedNotes = {
  vowel: "Checked ship/sheep, full/fool and coat/seat on playback. Wrote which pairs sound clearly different and which sit closer together.",
  rhoticity: "Listened to warm, carriage, paper and departure. Wrote down each word separately and whether an r-like sound is audible after the vowel.",
  stress: "Marked the strongest syllable in notebooks, conversation and departure, then the words that carry emphasis in one sentence from the clip.",
};

const EMPTY_NOTES: WorkedNotes = { vowel: "", rhoticity: "", stress: "" };

function joinNotes(notes: WorkedNotes) {
  const parts = [
    ["Vowel quality", notes.vowel],
    ["Rhoticity", notes.rhoticity],
    ["Stress", notes.stress],
  ]
    .filter(([, value]) => value.trim().length > 0)
    .map(([label, value]) => `${label}: ${value.trim()}`);
  return parts.join(" ");
}

export default function AccentWorkedExample() {
  const [notes, setNotes] = useState<WorkedNotes>(EXAMPLE_NOTES);
  const description = joinNotes(notes);

  const update = (key: keyof WorkedNotes, value: string) => {
    setNotes((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="at-worked" data-worked-example>
      <div className="at-worked-head">
        <h3>Edit the self-report notes</h3>
        <p>
          These three notes are <strong>Self-reported</strong>: they come from listening, not from the timing signal. Replace
          them with what you hear in your own clip, then read the sentence underneath.
        </p>
      </div>
      <div className="at-worked-grid">
        <div className="at-worked-field">
          <label htmlFor="worked-vowel">Vowel quality note</label>
          <textarea
            id="worked-vowel"
            rows={3}
            value={notes.vowel}
            onChange={(event) => update("vowel", event.target.value)}
          />
        </div>
        <div className="at-worked-field">
          <label htmlFor="worked-rhoticity">Rhoticity note</label>
          <textarea
            id="worked-rhoticity"
            rows={3}
            value={notes.rhoticity}
            onChange={(event) => update("rhoticity", event.target.value)}
          />
        </div>
        <div className="at-worked-field">
          <label htmlFor="worked-stress">Stress note</label>
          <textarea
            id="worked-stress"
            rows={3}
            value={notes.stress}
            onChange={(event) => update("stress", event.target.value)}
          />
        </div>
      </div>
      <div className="at-worked-actions">
        <button type="button" className="at-btn-primary" onClick={() => setNotes(EXAMPLE_NOTES)}>
          Restore worked example notes
        </button>
        <button type="button" className="at-btn-link" onClick={() => setNotes(EMPTY_NOTES)}>
          Clear notes
        </button>
      </div>
      <div className="at-worked-output" data-worked-output>
        <h3>Your plain-language description</h3>
        <p>
          {description ||
            "Write one listening note for each feature above. Then put the Measured numbers from the table beside these notes and read the whole description aloud to check it."}
        </p>
        <p className="at-worked-hint">Measured rhythm numbers come from the table above; keep them beside these listening notes.</p>
      </div>
    </div>
  );
}
