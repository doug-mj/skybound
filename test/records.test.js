import assert from 'node:assert/strict';
import test from 'node:test';
import { createRecords, formatTime } from '../src/records.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

test('times format as minutes, seconds, and hundredths', () => {
  assert.equal(formatTime(0), '0:00.00');
  assert.equal(formatTime(9.876), '0:09.87');
  assert.equal(formatTime(61.5), '1:01.50');
  assert.equal(formatTime(0.29), '0:00.29');
});

test('only faster runs replace the stored best, per level, and persist across sessions', () => {
  const storage = memoryStorage();
  const records = createRecords(storage);
  assert.equal(records.best('The Spire'), null);
  assert.deepEqual(records.submit('The Spire', 52.345), { time: 52.34, previous: null, isRecord: true });
  assert.equal(records.submit('The Spire', 60).isRecord, false);
  assert.equal(records.submit('The Spire', 52.34).isRecord, false);
  assert.deepEqual(records.submit('The Spire', 48.2), { time: 48.2, previous: 52.34, isRecord: true });
  records.submit('The Drifting Isles', 20);

  const reloaded = createRecords(storage);
  assert.equal(reloaded.best('The Spire'), 48.2);
  assert.equal(reloaded.best('The Drifting Isles'), 20);
});

test('the most coins collected in a run is kept per level, separately from times', () => {
  const storage = memoryStorage();
  const records = createRecords(storage);
  assert.equal(records.bestCoins('The Spire'), 0);
  assert.equal(records.submitCoins('The Spire', 5), 5);
  assert.equal(records.submitCoins('The Spire', 3), 5);
  assert.equal(records.submitCoins('The Spire', 8), 8);
  assert.equal(createRecords(storage).bestCoins('The Spire'), 8);
  assert.equal(records.best('The Spire'), null);
  assert.equal(createRecords(memoryStorage({ 'skybound.bestCoins': '{"The Spire":"all"}' })).bestCoins('The Spire'), 0);
  assert.equal(createRecords(null).submitCoins('The Spire', 4), 4);
});

test('missing, corrupt, or failing storage never breaks the game', () => {
  const corrupt = createRecords(memoryStorage({ 'skybound.bestTimes': '{not json' }));
  assert.equal(corrupt.best('The Spire'), null);
  assert.equal(corrupt.submit('The Spire', 30).isRecord, true);

  const bogus = createRecords(memoryStorage({ 'skybound.bestTimes': '{"The Spire":"fast"}' }));
  assert.equal(bogus.best('The Spire'), null);

  const full = createRecords({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
  assert.equal(full.submit('The Spire', 30).isRecord, true);

  const none = createRecords(null);
  assert.equal(none.best('The Spire'), null);
  assert.equal(none.submit('The Spire', 30).isRecord, true);
});
