// Chiptune songs, one per level, in a tiny step notation. Each token is one eighth note:
//   C4, F#5, Bb3  start a note        -  hold the previous note        .  rest
//   k s h         kick, snare, hi-hat (drum tracks only)                  |  bar line (ignored)
// A song can have several `sections` of equal length; the game picks one from the level's mood
// (0–1) at each phrase boundary, so the Jelly Drift turns from dusk to storm as you cross it.

const NOTE_OFFSETS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const DRUMS = new Set(['k', 's', 'h']);

// MIDI note number for a name like C4 (60), F#5, or Bb3.
export function noteNumber(name) {
  const match = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!match) throw new Error(`Unknown note "${name}"`);
  const [, letter, accidental, octave] = match;
  return 12 * (Number(octave) + 1) + NOTE_OFFSETS[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
}

export function noteFrequency(number) {
  return 440 * 2 ** ((number - 69) / 12);
}

// One entry per step: null, or the note (MIDI number) or drum that starts there and how many steps it lasts.
export function parseTrack(text) {
  const steps = [];
  let held = null;
  for (const token of text.split(/[\s|]+/).filter(Boolean)) {
    if (token === '-') {
      if (!held) throw new Error('"-" must follow a note');
      held.length++;
      steps.push(null);
      continue;
    }
    held = null;
    if (token === '.') steps.push(null);
    else if (DRUMS.has(token)) steps.push({ drum: token, length: 1 });
    else steps.push(held = { note: noteNumber(token), length: 1 });
  }
  return steps;
}

const DRIFTING_ISLES = {
  bpm: 140,
  sections: [{
    lead: { wave: 'pulse25', volume: 0.5, notes: `
      E5 - G5 - C6 - B5 A5 | G5 - D5 - B4 D5 G5 - | A5 - G5 E5 C5 - E5 - | F5 - A5 - C6 - A5 - |
      G5 - E5 G5 C6 - E6 - | D6 - B5 - G5 A5 B5 - | A5 - F5 A5 B5 - G5 B5 | C6 - - - G5 - C5 . ` },
    harmony: { wave: 'pulse12', volume: 0.28, pluck: true, notes: `
      . E4 . G4 . E4 . G4 | . B3 . D4 . B3 . D4 | . C4 . E4 . C4 . E4 | . A3 . C4 . A3 . C4 |
      . E4 . G4 . E4 . G4 | . B3 . D4 . B3 . D4 | . A3 . C4 . B3 . D4 | . E4 . G4 . E4 . . ` },
    bass: { wave: 'triangle', volume: 0.8, notes: `
      C3 - G3 - C4 - G3 - | G2 - D3 - G3 - D3 - | A2 - E3 - A3 - E3 - | F2 - C3 - F3 - C3 - |
      C3 - G3 - C4 - G3 - | G2 - D3 - G3 - D3 - | F2 - C3 - G2 - D3 - | C3 - G3 - C3 . . . ` },
    drums: { volume: 0.5, notes: `
      k h s h k k s h | k h s h k k s h | k h s h k k s h | k h s h k k s h |
      k h s h k k s h | k h s h k k s h | k h s h k k s h | k h s h k s s s ` },
  }],
};

const SPIRE = {
  bpm: 112,
  sections: [{
    lead: { wave: 'pulse50', volume: 0.42, pluck: true, notes: `
      E4 G4 B4 E5 - D5 B4 G4 | C5 E5 G5 - E5 - C5 - | D5 - G5 - B5 - A5 G5 | F#5 - - - A5 - F#5 D5 |
      E5 G5 B5 - A5 G5 E5 - | G5 - E5 - C5 E5 G5 C6 | B5 - A5 - F#5 - A5 - | D6 - - - - - . . ` },
    harmony: { wave: 'pulse12', volume: 0.22, notes: `
      B4 - - - G4 - - - | G4 - - - E4 - - - | G4 - - - B4 - - - | A4 - - - F#4 - - - |
      G4 - - - B4 - - - | E4 - - - G4 - - - | F#4 - - - A4 - - - | A4 - - - - - . . ` },
    bass: { wave: 'triangle', volume: 0.8, notes: `
      E2 . E3 . B2 . E3 . | C2 . C3 . G2 . C3 . | G2 . G3 . D3 . G3 . | D2 . D3 . A2 . D3 . |
      E2 . E3 . B2 . E3 . | C2 . C3 . G2 . C3 . | D2 . D3 . A2 . D3 . | D2 . D3 . D2 D3 D2 D3 ` },
    drums: { volume: 0.4, notes: `
      k . h . s . h . | k . h . s . h . | k . h . s . h . | k . h . s . h h |
      k . h . s . h . | k . h . s . h . | k . h . s . h . | k . s . s s s s ` },
  }],
};

const JELLY_DRIFT = {
  bpm: 92,
  sections: [{
    // Dusk: dreamy and floaty.
    lead: { wave: 'pulse12', volume: 0.42, notes: `
      A5 - - - G5 - F5 - | E5 - - - - - C5 - | D5 - F5 - Bb5 - - - | A5 - G5 - - - - - |
      C6 - - - A5 - C6 - | E6 - - - D6 - C6 - | D6 - - - F5 - Bb5 - | G5 - - - - - - . ` },
    harmony: { wave: 'pulse25', volume: 0.18, pluck: true, notes: `
      F4 A4 C5 A4 F4 A4 C5 A4 | E4 A4 C5 A4 E4 A4 C5 A4 | F4 Bb4 D5 Bb4 F4 Bb4 D5 Bb4 | E4 G4 C5 G4 E4 G4 C5 G4 |
      F4 A4 C5 A4 F4 A4 C5 A4 | E4 A4 C5 A4 E4 A4 C5 A4 | F4 Bb4 D5 Bb4 F4 Bb4 D5 Bb4 | E4 G4 C5 G4 E4 G4 C5 G4 ` },
    bass: { wave: 'triangle', volume: 0.7, notes: `
      F2 - - - C3 - - - | A2 - - - E3 - - - | Bb2 - - - F3 - - - | C3 - - - G3 - - - |
      F2 - - - C3 - - - | A2 - - - E3 - - - | Bb2 - - - F3 - - - | C3 - - - G3 - - - ` },
    drums: { volume: 0.3, notes: `
      k . h . . . h . | k . h . . . h . | k . h . . . h . | k . h . . . h . |
      k . h . . . h . | k . h . . . h . | k . h . . . h . | k . h . s . h . ` },
  }, {
    // The storm closes in: minor and tense.
    lead: { wave: 'pulse25', volume: 0.45, notes: `
      D5 - F5 - A5 - G5 F5 | F5 - D5 - Bb4 - D5 - | G5 - Bb5 - A5 - G5 F5 | E5 - - - C#5 - - - |
      A5 - - - F5 - D5 - | F5 - - - D5 - Bb4 - | D5 - G5 - Bb5 - A5 G5 | A5 - G5 - E5 - C#5 - ` },
    harmony: { wave: 'pulse12', volume: 0.22, pluck: true, notes: `
      . F4 . A4 . F4 . A4 | . D4 . F4 . D4 . F4 | . Bb3 . D4 . Bb3 . D4 | . C#4 . E4 . C#4 . E4 |
      . F4 . A4 . F4 . A4 | . D4 . F4 . D4 . F4 | . Bb3 . D4 . Bb3 . D4 | . C#4 . E4 . C#4 . E4 ` },
    bass: { wave: 'triangle', volume: 0.8, notes: `
      D2 D2 D3 D2 D2 D2 D3 D2 | Bb1 Bb1 Bb2 Bb1 Bb1 Bb1 Bb2 Bb1 | G2 G2 G3 G2 G2 G2 G3 G2 | A1 A1 A2 A1 A1 A1 A2 A1 |
      D2 D2 D3 D2 D2 D2 D3 D2 | Bb1 Bb1 Bb2 Bb1 Bb1 Bb1 Bb2 Bb1 | G2 G2 G3 G2 G2 G2 G3 G2 | A1 A1 A2 A1 A1 A2 A1 A2 ` },
    drums: { volume: 0.45, notes: `
      k h s h k k s h | k h s h k k s h | k h s h k k s h | k h s h k k s h |
      k h s h k k s h | k h s h k k s h | k h s h k k s h | k h s h s s s s ` },
  }],
};

const STORM_CROWN = {
  bpm: 76,
  sections: [{
    lead: { wave: 'pulse50', volume: 0.36, notes: `
      A4 - - - B4 - C5 - | C5 - - - B4 - A4 - | A4 - - - F4 - D4 - | E4 - - - G#4 - B4 - |
      C5 - - - B4 - A4 - | A4 - - - C5 - E5 - | D5 - - - B4 - G4 - | G#4 - - - - - B4 - ` },
    harmony: { wave: 'pulse12', volume: 0.2, notes: `
      E4 - - - C4 - - - | C4 - - - A3 - - - | D4 - - - F4 - - - | B3 - - - G#3 - - - |
      E4 - - - C4 - - - | C4 - - - A3 - - - | D4 - - - B3 - - - | B3 - - - G#3 - - - ` },
    bass: { wave: 'triangle', volume: 0.9, notes: `
      A1 A1 A2 A1 A1 A1 A2 A1 | F1 F1 F2 F1 F1 F1 F2 F1 | D2 D2 D3 D2 D2 D2 D3 D2 | E1 E1 E2 E1 E1 E1 E2 E1 |
      A1 A1 A2 A1 A1 A1 A2 A1 | F1 F1 F2 F1 F1 F1 F2 F1 | G1 G1 G2 G1 G1 G1 G2 G1 | E1 E1 E2 E1 E1 E2 E1 E2 ` },
    drums: { volume: 0.5, notes: `
      k . h . s . h . | k . h . s . h k | k . h . s . h . | k . h . s . h k |
      k . h . s . h . | k . h . s . h k | k . h . s . h . | k . h . s s s s ` },
  }],
};

export const songs = {
  'The Drifting Isles': DRIFTING_ISLES,
  'The Spire': SPIRE,
  'The Jelly Drift': JELLY_DRIFT,
  'The Storm Crown': STORM_CROWN,
};

// Parsed sections: { tracks: [{ name, wave, volume, pluck, steps }] }, all the same number of steps.
export function compileSong(song) {
  return {
    bpm: song.bpm,
    sections: song.sections.map(section => ({
      tracks: Object.entries(section).map(([name, { notes, ...voice }]) => ({ name, ...voice, steps: parseTrack(notes) })),
    })),
  };
}
