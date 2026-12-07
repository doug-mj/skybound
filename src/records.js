const TIMES_KEY = 'skybound.bestTimes';
const COINS_KEY = 'skybound.bestCoins';

export function formatTime(seconds) {
  const hundredths = Math.floor(seconds * 100 + 1e-6);
  const minutes = Math.floor(hundredths / 6000);
  const rest = hundredths % 6000;
  return `${minutes}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`;
}

// Best times and most coins in one run are keyed by level name. Storage can be missing, full, or
// hold corrupt data, so every access degrades to "no record" rather than breaking the game.
export function createRecords(storage) {
  function read(key) {
    try {
      const data = JSON.parse(storage?.getItem(key) ?? '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  function write(key, level, value) {
    try {
      storage?.setItem(key, JSON.stringify({ ...read(key), [level]: value }));
    } catch {
      // Keep playing even if the record can't be saved.
    }
  }

  function best(level) {
    const time = read(TIMES_KEY)[level];
    return Number.isFinite(time) && time > 0 ? time : null;
  }

  function bestCoins(level) {
    const coins = read(COINS_KEY)[level];
    return Number.isInteger(coins) && coins > 0 ? coins : 0;
  }

  // Keeps the most coins collected in one run; returns the stored best.
  function submitCoins(level, coins) {
    if (coins > bestCoins(level)) write(COINS_KEY, level, coins);
    return Math.max(coins, bestCoins(level));
  }

  function submit(level, seconds) {
    const time = Math.floor(seconds * 100 + 1e-6) / 100;
    const previous = best(level);
    const isRecord = previous === null || time < previous;
    if (isRecord) write(TIMES_KEY, level, time);
    return { time, previous, isRecord };
  }

  return { best, submit, bestCoins, submitCoins };
}

export function getBrowserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
