import assert from 'node:assert/strict';
import test from 'node:test';
import { levels } from '../src/game.js';
import { compileSong, noteNumber, parseTrack, songs } from '../src/music.js';

test('notes parse to MIDI numbers, held notes lengthen, and rests end them', () => {
  assert.equal(noteNumber('C4'), 60);
  assert.equal(noteNumber('A#4'), noteNumber('Bb4'));
  const steps = parseTrack('C4 - - . | E4 k');
  assert.deepEqual(steps, [{ note: 60, length: 3 }, null, null, null, { note: 64, length: 1 }, { drum: 'k', length: 1 }]);
  assert.throws(() => parseTrack('C4 . -'));
  assert.throws(() => parseTrack('H2'));
});

test('every level has a song whose tracks and mood sections line up in whole bars', () => {
  for (const { name } of levels) {
    assert.ok(songs[name], `${name} has a song`);
    const { sections } = compileSong(songs[name]);
    const length = sections[0].tracks[0].steps.length;
    assert.equal(length % 8, 0, `${name} is whole bars`);
    for (const { tracks } of sections) {
      for (const track of tracks) assert.equal(track.steps.length, length, `${name} ${track.name}`);
    }
  }
  assert.ok(songs['The Jelly Drift'].sections.length > 1, 'the Jelly Drift turns from dusk to storm');
});
