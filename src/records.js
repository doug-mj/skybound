const KEY = 'skybound.bestTimes';

export function formatTime(seconds) {
  const hundredths = Math.floor(seconds * 100 + 1e-6);
  const minutes = Math.floor(hundredths / 6000);
  const rest = hundredths % 6000;
  return `${minutes}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`;
}

// Best times are keyed by level name. Storage can be missing, full, or hold corrupt data,
// so every access degrades to "no record" rather than breaking the game.
export function createRecords(storage) {
  function read() {
    try {
      const data = JSON.parse(storage?.getItem(KEY) ?? '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  function best(level) {
    const time = read()[level];
    return Number.isFinite(time) && time > 0 ? time : null;
  }

  function submit(level, seconds) {
    const time = Math.floor(seconds * 100 + 1e-6) / 100;
    const previous = best(level);
    const isRecord = previous === null || time < previous;
    if (isRecord) {
      try {
        storage?.setItem(KEY, JSON.stringify({ ...read(), [level]: time }));
      } catch {
        // Keep playing even if the record can't be saved.
      }
    }
    return { time, previous, isRecord };
  }

  return { best, submit };
}

export function getBrowserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
