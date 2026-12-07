import { compileSong, noteFrequency, songs } from './music.js';

// Everything is synthesized with the Web Audio API: NES-style pulse, triangle, and noise voices for
// the music and effects, plus looping ambiences (fire, sparks, rain) that can be placed in the world.

const LOOKAHEAD = 0.2;
// Songs can change section (mood) every four bars of eighth notes.
const PHRASE = 32;
const PULSES = { pulse12: 0.125, pulse25: 0.25, pulse50: 0.5 };
const LOOP_SECONDS = { fire: 4, roar: 6, shock: 2, jelly: 2, mote: 2, portal: 4, rain: 2, wind: 4 };
// How far each kind of emitter carries (linear falloff, silent beyond `max`).
export const RANGES = {
  fire: { ref: 2.5, max: 16 },
  roar: { ref: 4, max: 14 },
  shock: { ref: 1, max: 6 },
  jelly: { ref: 0.6, max: 4.5 },
  mote: { ref: 0.6, max: 4.5 },
  portal: { ref: 1.5, max: 11 },
};

const SILENT = { setPosition() {}, setLevel() {}, stop() {} };

export function createSound() {
  let context = null;
  let master, musicBus, sfxBus, ambienceBus, noise;
  const waves = {};
  const buffers = {};
  let muted = false;
  let song = null;
  let mood = 0;
  let timer = null;

  function setup() {
    const AudioContext = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContext) return false;
    context = new AudioContext();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.connect(context.destination);
    master = context.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(limiter);
    musicBus = bus(0.3);
    sfxBus = bus(0.7);
    ambienceBus = bus(0.45);
    // Ambience is all noise-based; a low-pass keeps it a soft rumble rather than a harsh hiss.
    const soften = context.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 1400;
    soften.Q.value = 0.5;
    soften.connect(ambienceBus);
    ambienceBus = soften;
    noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
    for (const [name, duty] of Object.entries(PULSES)) {
      const real = new Float32Array(32);
      for (let n = 1; n < real.length; n++) real[n] = Math.sin(n * Math.PI * duty) / n;
      waves[name] = context.createPeriodicWave(real, new Float32Array(real.length));
    }
    // Pause with the page: the music scheduler can't keep time in a background tab.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) context.suspend();
      else context.resume();
    });
    return true;
  }

  function bus(volume) {
    const gain = context.createGain();
    gain.gain.value = volume;
    gain.connect(master);
    return gain;
  }

  function unlock() {
    if (!context && !setup()) return;
    if (context.state === 'suspended' && !document.hidden) context.resume();
    if (song && !song.gain) beginSong();
  }

  // --- Voices --------------------------------------------------------------------------------------

  function voice(time, frequency, duration, { wave = 'pulse25', volume = 0.5, pluck = false, slide }, destination) {
    const oscillator = context.createOscillator();
    if (wave === 'triangle') oscillator.type = 'triangle';
    else oscillator.setPeriodicWave(waves[wave]);
    oscillator.frequency.setValueAtTime(frequency, time);
    if (slide) oscillator.frequency.exponentialRampToValueAtTime(slide, time + duration);
    const gain = context.createGain();
    const peak = volume * 0.3;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.006);
    gain.gain.setTargetAtTime(pluck ? 0 : peak * 0.7, time + 0.006, pluck ? 0.08 : 0.25);
    gain.gain.setTargetAtTime(0, time + Math.max(0.01, duration - 0.02), 0.015);
    oscillator.connect(gain).connect(destination);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.12);
  }

  function burst(time, duration, { type = 'bandpass', frequency = 1000, to, q = 1, volume = 0.5, attack = 0.004 }, destination) {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(frequency, time);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, time + duration);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    source.connect(filter).connect(gain).connect(destination);
    source.start(time, Math.random() * 1.5);
    source.stop(time + duration + 0.05);
  }

  function drum(time, kind, volume, destination) {
    if (kind === 'k') {
      const oscillator = context.createOscillator();
      oscillator.frequency.setValueAtTime(150, time);
      oscillator.frequency.exponentialRampToValueAtTime(42, time + 0.12);
      const gain = context.createGain();
      gain.gain.setValueAtTime(volume * 0.9, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);
      oscillator.connect(gain).connect(destination);
      oscillator.start(time);
      oscillator.stop(time + 0.22);
    } else if (kind === 's') {
      burst(time, 0.1, { frequency: 1100, q: 0.9, volume: volume * 0.22 }, destination);
      voice(time, 190, 0.05, { wave: 'triangle', volume: volume * 0.8, pluck: true }, destination);
    } else {
      burst(time, 0.03, { frequency: 4200, q: 1.2, volume: volume * 0.07 }, destination);
    }
  }

  // --- Music ---------------------------------------------------------------------------------------

  function playSong(name) {
    stopSong();
    if (!songs[name]) return;
    song = { compiled: compileSong(songs[name]), step: 0, nextTime: 0, section: 0, gain: null };
    if (context) beginSong();
  }

  function beginSong() {
    song.gain = context.createGain();
    song.gain.connect(musicBus);
    song.nextTime = context.currentTime + 0.08;
    timer = setInterval(schedule, 25);
    schedule();
  }

  function schedule() {
    const { compiled } = song;
    const stepTime = 60 / compiled.bpm / 2;
    const length = compiled.sections[0].tracks[0].steps.length;
    // After a long stall, pick up from now rather than racing to catch up.
    if (song.nextTime < context.currentTime - 0.1) song.nextTime = context.currentTime + 0.02;
    while (song.nextTime < context.currentTime + LOOKAHEAD) {
      if (song.step % PHRASE === 0) song.section = Math.min(compiled.sections.length - 1, Math.floor(mood * compiled.sections.length));
      for (const track of compiled.sections[song.section].tracks) {
        const event = track.steps[song.step];
        if (!event) continue;
        if (event.drum) drum(song.nextTime, event.drum, track.volume, song.gain);
        else voice(song.nextTime, noteFrequency(event.note), event.length * stepTime, track, song.gain);
      }
      song.step = (song.step + 1) % length;
      song.nextTime += stepTime;
    }
  }

  function stopSong(fade = 0.3) {
    clearInterval(timer);
    timer = null;
    if (song?.gain) {
      const { gain } = song;
      gain.gain.setTargetAtTime(0, context.currentTime, fade / 3);
      setTimeout(() => gain.disconnect(), fade * 3000 + 500);
    }
    song = null;
  }

  // --- Effects -------------------------------------------------------------------------------------

  const EFFECTS = {
    jump(t) {
      voice(t, 260, 0.14, { wave: 'pulse25', volume: 0.55, pluck: true, slide: 640 }, sfxBus);
    },
    land(t, { strength = 0.5 } = {}) {
      burst(t, 0.1, { type: 'lowpass', frequency: 900, to: 200, volume: 0.25 + strength * 0.4 }, sfxBus);
      voice(t, 140, 0.08, { wave: 'triangle', volume: 0.4 + strength * 0.6, pluck: true, slide: 70 }, sfxBus);
    },
    coin(t) {
      voice(t, 988, 0.07, { wave: 'pulse25', volume: 0.45 }, sfxBus);
      voice(t + 0.07, 1319, 0.28, { wave: 'pulse25', volume: 0.45, pluck: true }, sfxBus);
    },
    allCoins(t) {
      [1047, 1319, 1568, 2093].forEach((frequency, index) =>
        voice(t + 0.35 + index * 0.07, frequency, 0.16, { wave: 'pulse12', volume: 0.4, pluck: true }, sfxBus));
    },
    fall(t) {
      voice(t, 880, 0.75, { wave: 'triangle', volume: 0.7, slide: 110 }, sfxBus);
      voice(t, 440, 0.75, { wave: 'pulse12', volume: 0.18, slide: 55 }, sfxBus);
    },
    sting(t) {
      voice(t, 1400, 0.28, { wave: 'pulse12', volume: 0.5, slide: 180 }, sfxBus);
      burst(t, 0.18, { frequency: 1500, q: 2, volume: 0.12 }, sfxBus);
    },
    burn(t) {
      burst(t, 0.45, { type: 'lowpass', frequency: 400, to: 1100, volume: 0.3, attack: 0.03 }, sfxBus);
      voice(t, 420, 0.35, { wave: 'pulse50', volume: 0.3, slide: 90 }, sfxBus);
    },
    shock(t) {
      // A harsh mains buzz, chopped by a fast gate, over a spray of crackle.
      const buzz = context.createOscillator();
      buzz.setPeriodicWave(waves.pulse50);
      buzz.frequency.value = 55;
      const gate = context.createGain();
      gate.gain.value = 0.5;
      const chopper = context.createOscillator();
      chopper.type = 'square';
      chopper.frequency.value = 28;
      const depth = context.createGain();
      depth.gain.value = 0.5;
      chopper.connect(depth).connect(gate.gain);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.6, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      buzz.connect(gate).connect(gain).connect(sfxBus);
      for (const oscillator of [buzz, chopper]) {
        oscillator.start(t);
        oscillator.stop(t + 0.75);
      }
      burst(t, 0.35, { frequency: 1600, q: 1.5, volume: 0.12 }, sfxBus);
      voice(t, 1800, 0.5, { wave: 'pulse12', volume: 0.3, slide: 260 }, sfxBus);
    },
    win(t) {
      [523, 659, 784, 1047].forEach((frequency, index) =>
        voice(t + index * 0.09, frequency, 0.1, { wave: 'pulse25', volume: 0.5 }, sfxBus));
      voice(t + 0.4, 784, 0.12, { wave: 'pulse25', volume: 0.5 }, sfxBus);
      voice(t + 0.52, 1047, 0.7, { wave: 'pulse25', volume: 0.55 }, sfxBus);
      voice(t + 0.52, 262, 0.7, { wave: 'triangle', volume: 0.8 }, sfxBus);
    },
    rotate(t) {
      burst(t, 0.25, { frequency: 400, to: 1500, q: 1.2, volume: 0.12, attack: 0.08 }, sfxBus);
    },
  };

  function play(name, options) {
    if (!context || !EFFECTS[name]) return;
    EFFECTS[name](context.currentTime + 0.005, options);
  }

  // Thunder rolls in after the flash: later and softer the further away the strike.
  function thunder(strength, distance) {
    if (!context) return;
    const t = context.currentTime + distance / 40;
    const loudness = Math.min(1, 30 / distance) * (0.4 + strength * 0.6) * 0.5;
    burst(t, 0.18, { frequency: 900, q: 0.6, volume: 0.15 * loudness }, ambienceBus);
    burst(t, 2.8, { type: 'lowpass', frequency: 320, to: 60, volume: 0.9 * loudness, attack: 0.05 }, ambienceBus);
    burst(t + 0.25, 2.2, { type: 'lowpass', frequency: 200, to: 50, volume: 0.6 * loudness, attack: 0.3 }, ambienceBus);
  }

  // --- Loops ---------------------------------------------------------------------------------------

  function loopBuffer(kind) {
    if (buffers[kind]) return buffers[kind];
    const rate = context.sampleRate;
    const length = Math.round(LOOP_SECONDS[kind] * rate);
    const fade = Math.round(rate * 0.25);
    const data = renderLoop(kind, length + fade, rate);
    // Crossfade the extra tail into the start so the loop has no seam.
    for (let index = 0; index < fade; index++) {
      const mix = index / fade;
      data[index] = data[index] * mix + data[length + index] * (1 - mix);
    }
    const buffer = context.createBuffer(1, length, rate);
    buffer.copyToChannel(data.subarray(0, length), 0);
    return (buffers[kind] = buffer);
  }

  // A looping ambience. With a `range`, it is placed in the world and fades out with distance.
  function loop(kind, { volume = 1, spatial = true } = {}) {
    if (!context) return SILENT;
    const source = context.createBufferSource();
    source.buffer = loopBuffer(kind);
    source.loop = true;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    let panner = null;
    if (spatial) {
      const { ref, max } = RANGES[kind];
      panner = new PannerNode(context, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: ref, maxDistance: max, rolloffFactor: 1 });
      gain.connect(panner).connect(ambienceBus);
    } else {
      gain.connect(ambienceBus);
    }
    source.start(0, Math.random() * source.buffer.duration);
    let level = 0;
    return {
      setPosition(x, y, z) {
        if (!panner) return;
        if (panner.positionX) {
          panner.positionX.value = x;
          panner.positionY.value = y;
          panner.positionZ.value = z;
        } else {
          panner.setPosition(x, y, z);
        }
      },
      setLevel(value, smoothing = 0.05) {
        if (Math.abs(value - level) < 0.005) return;
        level = value;
        gain.gain.setTargetAtTime(value * volume, context.currentTime, smoothing);
      },
      stop() {
        gain.gain.setTargetAtTime(0, context.currentTime, 0.1);
        source.stop(context.currentTime + 0.6);
        setTimeout(() => (panner ?? gain).disconnect(), 800);
      },
    };
  }

  // Hear the world from the player's position, facing the way the camera looks.
  function setListener({ x, y, z }, forward) {
    if (!context) return;
    const { listener } = context;
    if (listener.positionX) {
      listener.positionX.value = x;
      listener.positionY.value = y;
      listener.positionZ.value = z;
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = 0;
      listener.upY.value = 1;
      listener.upZ.value = 0;
    } else {
      listener.setPosition(x, y, z);
      listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  function setMuted(value) {
    muted = value;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, 0.03);
  }

  return {
    unlock,
    playSong,
    stopSong,
    setMood(value) { mood = value; },
    play,
    thunder,
    loop,
    setListener,
    get muted() { return muted; },
    setMuted,
  };
}

// --- Loop synthesis ----------------------------------------------------------------------------------

// Fills a buffer of `length` samples. Tones use whole cycles per loop so the seam stays clean.
function renderLoop(kind, length, rate) {
  const data = new Float32Array(length);
  const TAU = Math.PI * 2;
  let brown = 0;
  let previous = 0;
  let soft = 0;
  const brownNoise = () => (brown = (brown + (Math.random() * 2 - 1) * 0.04) * 0.985);
  const pops = (count, size, tone) => {
    for (let pop = 0; pop < count; pop++) {
      const at = Math.floor(Math.random() * length);
      const span = Math.floor(rate * (0.002 + Math.random() * size));
      const loudness = (0.2 + Math.random() * 0.8) * 0.35;
      for (let index = 0; index < span && at + index < length; index++) {
        const decay = Math.exp(-index / (span * 0.25));
        const white = Math.random() * 2 - 1;
        data[at + index] += (tone ? Math.sin(index * tone) * 0.5 + white * 0.5 : white) * decay * loudness;
      }
    }
  };

  for (let index = 0; index < length; index++) {
    const t = index / rate;
    const white = Math.random() * 2 - 1;
    // First difference of white noise: a bright hiss.
    const hiss = white - previous;
    previous = white;
    switch (kind) {
      case 'fire': {
        const swell = 0.7 + 0.2 * Math.sin(TAU * 0.5 * t) + 0.1 * Math.sin(TAU * 1.25 * t + 1);
        data[index] = brownNoise() * 5 * swell;
        break;
      }
      case 'roar': {
        // A deep, slow-swelling rumble without the crackle: the body of the blaze.
        const swell = 0.65 + 0.25 * Math.sin(TAU * 0.2 * t) + 0.1 * Math.sin(TAU * 0.55 * t + 2);
        data[index] = brownNoise() * 6 * swell;
        break;
      }
      case 'shock': {
        let buzz = 0;
        for (let harmonic = 1; harmonic <= 9; harmonic += 2) buzz += Math.sin(TAU * 60 * harmonic * t) / harmonic;
        const flutter = 0.6 + 0.4 * Math.sin(TAU * 30 * t) * Math.sin(TAU * 7 * t);
        data[index] = buzz * 0.35 * flutter + hiss * 0.015 * flutter;
        break;
      }
      case 'jelly': {
        const phase = TAU * 440 * t + 3 * Math.sin(TAU * 3 * t);
        const tremolo = 0.6 + 0.4 * Math.sin(TAU * 1.5 * t);
        data[index] = (Math.sin(phase) * 0.5 + Math.sin(phase * 1.5) * 0.2) * tremolo * 0.5;
        break;
      }
      case 'mote': {
        const flicker = 0.55 + 0.25 * Math.sin(TAU * 7.5 * t) + 0.2 * Math.sin(TAU * 13 * t + 2);
        data[index] = brownNoise() * 3 * flicker;
        break;
      }
      case 'portal': {
        let chord = 0;
        for (const [frequency, wobble] of [[523.25, 0.5], [659.25, 0.75], [783.75, 0.25], [1046.5, 1]]) {
          chord += Math.sin(TAU * frequency * t) * (0.6 + 0.4 * Math.sin(TAU * wobble * t));
        }
        data[index] = chord * 0.15;
        break;
      }
      case 'rain':
        // A soft, muffled hush: low-passed noise rather than bright white noise.
        soft += (white - soft) * 0.12;
        data[index] = soft * 0.3 + brownNoise() * 3;
        break;
      case 'wind': {
        const gust = 0.5 + 0.35 * Math.sin(TAU * 0.25 * t) + 0.15 * Math.sin(TAU * 0.75 * t + 2);
        data[index] = brownNoise() * 6 * gust;
        break;
      }
    }
  }
  // Occasional soft crackles; tone-heavy so they read as pops rather than static.
  if (kind === 'fire') pops(Math.round(length / rate * 6), 0.012, 0.3);
  if (kind === 'shock') pops(Math.round(length / rate * 12), 0.006, 0.6);
  if (kind === 'mote') pops(Math.round(length / rate * 4), 0.008, 0.3);
  if (kind === 'rain') pops(Math.round(length / rate * 12), 0.003, 0.4);
  let peak = 0;
  for (const sample of data) peak = Math.max(peak, Math.abs(sample));
  if (peak > 0) for (let index = 0; index < length; index++) data[index] *= 0.9 / peak;
  return data;
}
