// A brass section synthesized from scratch, in the browser.
//
// A score (see ballad.js) goes through four stages:
//   flatten      bars of notes -> timed notes and the breaths between phrases
//   perform      one part -> control curves: pitch, blowing level, how open the tone is, air noise
//   makeSynth    control curves -> sound, one harmonic at a time; louder playing lets more harmonics speak
//   createPlayer the voices through a modelled room, a hall reverb and a mastering chain, with transport
//
// Every instrument is the same model; a trumpet, a horn and a tuba differ only in their part settings.

const CONTROL_RATE = 1000;  // control points a second
const NOTE_INDEX = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

function midi(name) {
  return NOTE_INDEX[name.slice(0, -1)] + 12 * (Number(name.slice(-1)) + 1);
}

// Seeded, so the same score always gives the same performance.
function makeRandom(seed) {
  let state = seed >>> 0;
  const uniform = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return {
    uniform,
    between: (low, high) => low + (high - low) * uniform(),
    normal: () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform()),
  };
}

const clamp01 = x => Math.min(Math.max(x, 0), 1);

// --- flatten: the score into absolute times ---------------------------------------

const BREATH_GAP = 0.25;  // the player breathes in any gap at least this long

// Seconds at a position in beats; the tempo eases off past the ritardando point.
function makeClock(score) {
  const beat = 60 / score.bpm;
  return beats => {
    const late = Math.max(0, beats - score.ritard_from);
    return 0.3 + beat * (beats + 0.02 * late * late);
  };
}

function flatten(bars, score, random) {
  const clock = makeClock(score);
  const notes = [];
  bars.forEach((bar, barIndex) => {
    for (const [beatInBar, name, length, velocity, flags] of bar) {
      const position = barIndex * 4 + beatInBar;
      const start = clock(position) + random.between(-0.004, 0.022);  // sits a touch behind the beat
      const softest = score.softest_velocity;
      notes.push({
        start, end: start + clock(position + length) - clock(position),
        pitch: midi(name), flags,
        level: 0.15 + 0.85 * clamp01((velocity - softest) / (124 - softest)) ** 1.3,
      });
    }
  });
  for (let i = 0; i + 1 < notes.length; i++) {
    const current = notes[i], following = notes[i + 1];
    if (following.flags.includes('s')) current.end = following.start;  // a slur leaves no gap
    else current.end = Math.min(current.end, following.start - 0.045);
  }

  const breaths = [{ end: notes[0].start - score.inhale_gap, length: 0.5 }];
  const phrases = [[notes[0]]];
  for (let i = 0; i + 1 < notes.length; i++) {
    const gap = notes[i + 1].start - notes[i].end;
    if (gap > BREATH_GAP) {
      breaths.push({ end: notes[i + 1].start - score.inhale_gap, length: Math.max(0.08, Math.min(gap - 0.06 - score.inhale_gap, 0.5)) });
      phrases.push([]);
    }
    phrases[phrases.length - 1].push(notes[i + 1]);
  }
  for (const phrase of phrases) {
    const begin = phrase[0].start, finish = phrase[phrase.length - 1].end;
    phrase.forEach((note, i) => {
      // 0 on a fresh breath, 1 when the air has run out; short phrases never tire.
      note.tired = finish - begin > 2 ? (note.start - begin) / (finish - begin) : 0;
      note.phraseEnd = i === phrase.length - 1;
    });
  }
  return { notes, breaths };
}

// --- perform: one part into control curves ----------------------------------------

function perform(part, notes, breaths, score, total, random) {
  const curve = () => new Float32Array(total);
  const smooth = (x, tau) => {  // two one-pole low-passes in a row
    const a = Math.exp(-1 / (tau * CONTROL_RATE)), out = Float32Array.from(x);
    for (let pass = 0; pass < 2; pass++) {
      let y = 0;
      for (let i = 0; i < total; i++) { y = (1 - a) * out[i] + a * y; out[i] = y; }
    }
    return out;
  };
  const slowNoise = rateHz => {  // band-limited random wander, unit variance
    const points = Float32Array.from({ length: Math.ceil(total / CONTROL_RATE * rateHz) + 2 }, random.normal);
    return Float32Array.from({ length: total }, (_, i) => {
      const x = i / CONTROL_RATE * rateHz, j = Math.floor(x);
      return points[j] * (1 - (x - j)) + points[j + 1] * (x - j);
    });
  };
  const frame = seconds => Math.min(Math.max(Math.floor(seconds * CONTROL_RATE), 0), total);

  const mute = curve();  // 1 while the mute is in
  const clock = makeClock(score);
  for (const [from, to] of part.muted ?? []) mute.fill(1, frame(clock(from)), frame(clock(to)));

  const pitchTarget = curve().fill(notes[0].pitch);
  const levelTarget = curve(), bend = curve(), vibratoDepth = curve();
  const slur = curve();     // 1 at the middle of each slurred note change
  const tongue = curve();   // 1 at each tongued attack, decaying
  const onset = curve();    // brightness bloom that peaks just after a tongued attack
  const breathy = curve();  // 1 where the tone is deliberately airy
  const clicks = curve();   // valve noise
  const hand = curve();     // how far a plunger is off the bell: 0 covering it, 1 clear of it
  const slurScale = score.slur_width / 0.016;
  // A tongued note sets its pitch during the silence before it, so only slurs glide.
  const pitchLead = 5 * score.slur_time;

  notes.forEach((note, i) => {
    const a = frame(note.start), b = frame(note.end);
    const has = flag => note.flags.includes(flag);
    const slurred = has('s');
    const duration = note.end - note.start;
    pitchTarget.fill(note.pitch, slurred ? a : frame(note.start - pitchLead));
    for (let j = a; j < b; j++) {
      const span = j / CONTROL_RATE - note.start, progress = clamp01(span / duration);
      let shape = 1;
      if (has('c')) shape = 0.45 + 0.55 * progress ** 1.3;
      else if (duration > 0.5) shape = 0.7 + 0.3 * Math.sin(Math.PI * progress ** 1.6);  // held notes start back, swell, then relax
      if (has('d')) shape *= 1 - 0.7 * progress ** 1.5;
      if (i === notes.length - 1) shape *= clamp01(1.15 - span / duration) ** 1.5;  // the last note fades away
      else if (note.phraseEnd) shape *= clamp01((duration - span) / 0.09) ** 0.7;  // phrase endings taper; other notes stop on the tongue
      levelTarget[j] = note.level * shape * (1 - 0.12 * note.tired);
      bend[j] -= 0.05 * note.tired;  // pitch sags as the air runs out
      if (has('g')) bend[j] -= 1.6 * clamp01(1 - span / 0.11) ** 1.5;  // scoop up into the note
      // The sag is over by the middle of the note, which then holds.
      if (has('b')) bend[j] -= 0.9 * Math.sin(Math.PI * clamp01((progress - 0.06) / 0.4)) ** 2;
      if (has('h')) breathy[j] = 1;
      // A held note starts covered and opens into a wah; short notes stay mostly covered.
      hand[j] = duration > 0.8 ? clamp01(span / Math.min(0.45 * duration, 0.7)) ** 2 : 0.15;
      if (duration > 0.42) {
        const depth = (has('v') ? score.vibrato_depth : 0.15) * (part.vibrato ?? 1);
        const bloom = Math.max(0.4, score.vibrato_bloom * duration);
        vibratoDepth[j] = depth * clamp01((span - 0.2) / bloom) * clamp01((duration - span) / 0.08);
      }
    }
    if (slurred) {
      for (let j = frame(note.start - 0.03 * slurScale); j < frame(note.start + 0.05 * slurScale); j++) {
        slur[j] = Math.max(slur[j], Math.exp(-(((j / CONTROL_RATE - note.start) / score.slur_width) ** 2)));
      }
      if (i > 0 && Math.abs(note.pitch - notes[i - 1].pitch) <= 4) {  // small steps are valve changes, which click
        const strength = random.between(0.4, 1.0);
        for (let j = a; j < frame(note.start + 0.02); j++) clicks[j] += strength * Math.exp(-(j / CONTROL_RATE - note.start) / 0.003);
      }
      // A slurred note grows out of the level the last one ended at.
      const blend = Math.min(Math.floor(score.legato_blend * CONTROL_RATE), Math.floor((b - a) / 2));
      for (let j = 0; j < blend && a > 0; j++) {
        const x = blend > 1 ? j / (blend - 1) : 1, w = x * x * (3 - 2 * x);
        levelTarget[a + j] = levelTarget[a - 1] * (1 - w) + levelTarget[a + j] * w;
      }
    } else {
      for (let j = a; j < frame(note.start + 0.3); j++) {
        const tail = j / CONTROL_RATE - note.start;
        tongue[j] += Math.exp(-tail / 0.03);
        onset[j] += (tail / 0.025) * Math.exp(1 - tail / 0.025);
        bend[j] -= 0.2 * Math.exp(-tail / 0.018);  // the note settles up into pitch
      }
    }
  });

  const level = smooth(levelTarget, part.level_smoothing ?? score.level_smoothing);
  const breath = slowNoise(5);
  for (let i = 0; i < total; i++) {
    level[i] = Math.max(level[i] * (1 - score.slur_dip * slur[i]) * (1 + 0.3 * tongue[i]) * (1 + 0.04 * breath[i]), 0);
  }
  const airy = smooth(breathy, 0.08);
  const plunger = smooth(hand, 0.03);

  const rateWander = slowNoise(0.7), fastJitter = slowNoise(9), slowJitter = slowNoise(2);
  const pitch = smooth(pitchTarget, score.slur_time), depth = smooth(vibratoDepth, 0.02);
  const wobble = curve(), jitter = curve();
  let vibratoPhase = 0;
  for (let i = 0; i < total; i++) {
    vibratoPhase += (score.vibrato_rate + 0.35 * rateWander[i]) / CONTROL_RATE;
    wobble[i] = depth[i] * Math.sin(2 * Math.PI * vibratoPhase);
    jitter[i] = 0.035 * fastJitter[i] + 0.025 * slowJitter[i];
    pitch[i] += bend[i];
  }

  // Louder playing opens the spectrum. The opening trails the level slightly, so the low
  // harmonics of each attack speak first, and it closes down mid-slur, where the valves are half way.
  const openness = smooth(level, 0.012).map(x => Math.min(x, 1.1) ** 1.5);
  const articulation = curve(), chiff = curve();
  for (let i = 0; i < total; i++) {
    articulation[i] = (1 + 0.2 * onset[i]) * (1 - 0.45 * slur[i]) * (1 - 0.3 * airy[i]);
    // A muffled rush through half-open valves on slurs, and the valves themselves.
    chiff[i] = score.valve_noise * (0.03 * slur[i] * (level[i] > 0.01) + 0.05 * clicks[i]);
  }

  // Inhales: a rush of air that rises in pitch and cuts off just before the phrase.
  const inhale = curve(), inhaleThroat = curve(), inhaleMouth = curve();
  for (const { end, length } of breaths) {
    const a = Math.floor((end - length) * CONTROL_RATE), b = Math.floor(end * CONTROL_RATE);
    for (let j = Math.max(a, 0); j < Math.min(b, total); j++) {
      const x = (j - a) / (b - a - 1), envelope = Math.sin(Math.PI * x ** 1.8) ** 1.5;
      const strength = score.inhale_gain * Math.min(1, length / 0.35) * envelope, rise = score.inhale_sweep * x;
      inhale[j] = envelope;
      inhaleThroat[j] = strength * (1 - rise);
      inhaleMouth[j] = strength * rise;
    }
  }
  return { pitch, wobble, jitter, level, openness, articulation, chiff, inhale, inhaleThroat, inhaleMouth, mute, plunger };
}

// Everything the synth needs to play the score: a set of control curves per voice.
function performScore(score) {
  const random = makeRandom(3);
  const flat = score.parts.map(part => flatten(part.notes, score, random));
  const duration = Math.max(...flat.map(({ notes }) => notes[notes.length - 1].end)) + 3.5;
  const total = Math.floor(duration * CONTROL_RATE);
  const clock = makeClock(score);
  const barCount = Math.max(...score.parts.map(part => part.notes.length));
  return {
    duration,
    hiss: score.hiss,
    rolloff: score.rolloff,
    bars: Array.from({ length: barCount + 1 }, (_, bar) => clock(4 * bar)),  // when each bar line falls
    voices: score.parts.map((part, i) => ({
      instrument: part.instrument,
      tone: part.tone, air: part.air, brightness: part.brightness, bell: part.bell,
      notes: flat[i].notes,
      curves: perform(part, flat[i].notes, flat[i].breaths, score, total, random),
    })),
  };
}

// The corner of the spectrum's roll-off, in Hz, for a voice at one control frame.
function cornerAt(voice, i, brightness = 1, dynamics = 1, vibrato = 1) {
  const c = voice.curves;
  return voice.brightness * brightness * (350 + 3000 * dynamics * c.openness[i])
    * (1 + 0.07 * vibrato * c.wobble[i] / 0.3) * c.articulation[i];
}

// How much of a harmonic at `hz` gets out of a bell with a mute in it, next to the open bell.
// `open` is how far a plunger is off the bell, 0 to 1; the other mutes ignore it.
function muteGain(kind, hz, open) {
  const peak = (centre, octaves, gain) => gain * Math.exp(-((Math.log2(hz / centre) / octaves) ** 2));
  if (kind === 'plunger') {
    // Covered, the bell lets out a muffled hum with one vowel-like resonance. As the hand comes away the
    // resonance climbs and the top opens up, which is the wah; clear of the bell it is the open horn.
    const cutoff = 800 * 8 ** open, vowel = 600 * 3.5 ** open;
    const covered = (0.75 + 0.25 * open) * (1 + peak(vowel, 0.45, 2.5 * (1 - open))) / (1 + (hz / cutoff) ** 2);
    return covered + (1 - covered) * open ** 2;
  }
  if (kind === 'harmon') {
    // The body of the note drops well back but stays, two broad resonances of the mute's cavity add the nasal
    // edge, and the top is let out far more than by the open bell: a buzz across the whole range, not a band of it.
    const x = (hz / 1000) ** 2;
    return 0.5 * (0.65 + 0.35 * x / (1 + x)) * (1 + peak(1600, 0.4, 0.6) + peak(3500, 0.5, 0.4)) * (1 + Math.min((hz / 2500) ** 1.5, 8));
  }
  if (kind === 'cup') {
    // The cup covers the bell: a hollow, covered tone with a bump near 900 Hz and the top closed in.
    return 0.8 * (1 + peak(900, 0.5, 1.5)) / (1 + (hz / 1500) ** 3);
  }
  return 1;
}

// --- makeSynth: control curves into sound -----------------------------------------
// Uses nothing outside itself but muteGain: the source text of both is also loaded into an AudioWorklet.

function makeSynth(performance, sampleRate) {
  const CHUNK = 128;
  const MAX_HARMONICS = 400;
  const TOP_HZ = Math.min(16000, 0.45 * sampleRate);
  const SHIMMER_HZ = 6;
  const NOISE_RMS = 0.2;
  const LOOP_FADE = 256;  // samples of fade either side of the loop point
  const CONTROL_RATE = 1000;
  const framesPerSample = CONTROL_RATE / sampleRate;
  const totalSamples = Math.floor(performance.duration * sampleRate);
  // What the dials set, each 1 for the score as written:
  //   brass    how brassy every horn is: brightness, bell cutoff and roll-off moved together
  //   vibrato  scales vibrato and pitch drift
  //   breath   scales the air riding on the tone
  //   mute     which mute the muted passages use: 'plunger', 'harmon', 'cup', or 'open' for none
  const params = { brass: 1, vibrato: 1, breath: 1, mute: 'plunger' };
  const SHIMMER = 0.07;  // how far each harmonic's level wanders
  let position = 0;
  let loop = null;  // [first sample, sample after the last]
  let fadeIn = 0;   // samples left of the fade back in after a loop jump

  function at(curve, frame) {
    const i = Math.min(Math.max(Math.floor(frame), 0), curve.length - 2);
    const f = Math.min(Math.max(frame - i, 0), 1);
    return curve[i] * (1 - f) + curve[i + 1] * f;
  }

  // Deterministic unit-variance noise for (voice, harmonic, point): each harmonic wanders by itself.
  function wander(voice, harmonic, point) {
    let sum = 0;
    for (let draw = 0; draw < 3; draw++) {
      let h = (voice * 73856093) ^ (harmonic * 19349663) ^ (point * 83492791) ^ (draw * 2654435761);
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      sum += ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    return (sum - 1.5) * 2;
  }

  // White noise through a second-order Butterworth high-pass then low-pass, at a set loudness.
  function makeBand(low, high) {
    function coefficients(freq, highpass) {
      const w = 2 * Math.PI * freq / sampleRate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2;
      const a0 = 1 + alpha;
      const b = highpass ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
      return [b[0] / a0, b[1] / a0, b[2] / a0, -2 * cos / a0, (1 - alpha) / a0];
    }
    const hp = coefficients(low, true), lp = coefficients(high, false);
    const s = new Float64Array(8);
    const band = {
      scale: 1,
      next() {
        const x = Math.random() * 2 - 1;
        const y = hp[0] * x + hp[1] * s[0] + hp[2] * s[1] - hp[3] * s[2] - hp[4] * s[3];
        s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
        const z = lp[0] * y + lp[1] * s[4] + lp[2] * s[5] - lp[3] * s[6] - lp[4] * s[7];
        s[5] = s[4]; s[4] = y; s[7] = s[6]; s[6] = z;
        return z * band.scale;
      },
    };
    let power = 0;
    for (let i = 0; i < 30000; i++) { const x = band.next(); power += x * x; }
    band.scale = NOISE_RMS / Math.sqrt(power / 30000);
    return band;
  }

  const voices = performance.voices.map((source, index) => ({
    source, index,
    phase: 0,
    primed: false,
    mute: 0, muteTarget: 0,
    f: 0, amp: 0, hiss: 0, chiff: 0, throat: 0, mouth: 0,
    gains: new Float32Array(MAX_HARMONICS + 1),
    nextGains: new Float32Array(MAX_HARMONICS + 1),
    count: 0,
    hissBand: makeBand(1800, 7000),
    chiffBand: makeBand(500, 2200),
    throatBand: makeBand(400, 1400),
    mouthBand: makeBand(1400, 4500),
  }));

  // The voice's state at one instant: frequency, tone and noise amplitudes, and a gain per harmonic.
  function measure(voice, sample, gains) {
    const source = voice.source, curves = source.curves;
    const frame = sample * framesPerSample;
    const wobble = at(curves.wobble, frame) * params.vibrato;
    const pitch = at(curves.pitch, frame) + wobble + at(curves.jitter, frame) * params.vibrato;
    const f = 440 * Math.pow(2, (pitch - 69) / 12);
    const level = at(curves.level, frame);
    // One step of the brass dial is the distance from a mellow horn to a blaring one: a brighter corner,
    // a higher bell cutoff and a slower roll-off, each from the horn's own setting.
    const brass = params.brass - 1;
    const corner = source.brightness * Math.pow(1.48, brass) * (350 + 3000 * at(curves.openness, frame))
      * (1 + 0.07 * wobble / 0.3) * at(curves.articulation, frame);
    const bell = source.bell * Math.pow(1.75, brass);  // below this the bell radiates poorly, so low harmonics are weak
    const rolloff = performance.rolloff - 0.5 * brass;
    const muted = at(curves.mute, frame) > 0.5 && params.mute !== 'open';
    const plunger = at(curves.plunger, frame);
    const point = sample / sampleRate * SHIMMER_HZ, p0 = Math.floor(point), blend = point - p0;
    let count = 0;
    if (level > 1e-4) {
      const top = Math.min(TOP_HZ, 10 * corner);  // nothing audible lies far above the corner
      for (let k = 1; k <= MAX_HARMONICS && k * f < top; k++) {
        const fk = k * f, r = fk / bell;
        const drift = wander(voice.index, k, p0) * (1 - blend) + wander(voice.index, k, p0 + 1) * blend;
        gains[k] = r / Math.sqrt(1 + r * r) / (1 + Math.pow(fk / corner, rolloff)) * (1 + SHIMMER * drift)
          * (muted ? muteGain(params.mute, fk, plunger) : 1);
        count = k;
      }
    }
    return {
      f, count,
      amp: source.tone * Math.pow(level, 0.6),
      hiss: source.air * performance.hiss * params.breath * level,  // air riding on the note
      chiff: source.air * at(curves.chiff, frame),
      throat: source.air * at(curves.inhaleThroat, frame),
      mouth: source.air * at(curves.inhaleMouth, frame),
    };
  }

  function renderChunk(voice, out, offset, n) {
    if (!voice.primed) {
      const now = measure(voice, position, voice.gains);
      voice.gains.fill(0, now.count + 1);
      Object.assign(voice, now);
      voice.primed = true;
    }
    const next = measure(voice, position + n, voice.nextGains);
    voice.nextGains.fill(0, next.count + 1);
    const count = Math.max(voice.count, next.count);
    const gains = voice.gains, nextGains = voice.nextGains;
    const breathing = voice.throat + voice.mouth + next.throat + next.mouth > 0;
    for (let j = 0; j < n; j++) {
      const x = j / n;
      voice.phase += (voice.f + (next.f - voice.f) * x) / sampleRate;
      voice.phase -= Math.floor(voice.phase);
      let sample = 0;
      if (count) {
        const theta = 2 * Math.PI * voice.phase, twoCos = 2 * Math.cos(theta);
        let before = 0, current = Math.sin(theta);
        sample = (gains[1] + (nextGains[1] - gains[1]) * x) * current;
        for (let k = 2; k <= count; k++) {  // sin(k·theta) from the two harmonics below it
          const following = twoCos * current - before;
          before = current; current = following;
          sample += (gains[k] + (nextGains[k] - gains[k]) * x) * current;
        }
        sample *= voice.amp + (next.amp - voice.amp) * x;
      }
      sample += (voice.hiss + (next.hiss - voice.hiss) * x) * voice.hissBand.next()
        + (voice.chiff + (next.chiff - voice.chiff) * x) * voice.chiffBand.next();
      if (breathing) {
        sample += (voice.throat + (next.throat - voice.throat) * x) * voice.throatBand.next()
          + (voice.mouth + (next.mouth - voice.mouth) * x) * voice.mouthBand.next();
      }
      voice.mute += (voice.muteTarget - voice.mute) * 0.003;
      // Fade around a loop jump so the splice doesn't click.
      let fade = 1;
      if (loop && loop[1] - (position + j) < LOOP_FADE) fade = Math.max(loop[1] - (position + j), 0) / LOOP_FADE;
      else if (fadeIn > 0) fade = 1 - (fadeIn - j) / LOOP_FADE;
      out[offset + j] = sample * (1 - voice.mute) * Math.min(Math.max(fade, 0), 1);
    }
    voice.gains = nextGains; voice.nextGains = gains;
    Object.assign(voice, next);
  }

  function jump(sample) {
    position = sample;
    for (const voice of voices) voice.primed = false;
  }

  return {
    params,
    get seconds() { return position / sampleRate; },
    get ended() { return position >= totalSamples; },
    seek(seconds) { jump(Math.min(Math.max(0, Math.round(seconds * sampleRate)), totalSamples)); fadeIn = 0; },
    mute(index, muted) { voices[index].muteTarget = muted ? 1 : 0; },
    setLoop(range) { loop = range && range.map(seconds => Math.round(seconds * sampleRate)); },
    // Fills one Float32Array per voice with the next `length` samples; silence past the end.
    render(outputs, length) {
      for (let offset = 0; offset < length;) {
        if (loop && position >= loop[1]) { jump(loop[0]); fadeIn = LOOP_FADE; }
        let n = Math.min(CHUNK, length - offset);
        if (loop && position < loop[1]) n = Math.min(n, loop[1] - position);
        if (position >= totalSamples) {
          for (const out of outputs) out.fill(0, offset, offset + n);
        } else {
          voices.forEach((voice, i) => renderChunk(voice, outputs[i], offset, n));
          position += n;
          fadeIn = Math.max(fadeIn - n, 0);
        }
        offset += n;
      }
    },
  };
}

// Bus compressor: evens out the loud passages, both channels moved together.
// Self-contained for the same reason as makeSynth.
function makeCompressor(settings, sampleRate) {
  const block = Math.round(0.005 * sampleRate);
  let filled = 0, power = 0, state = 0, gain = 1, step = 0;
  return function process(left, right, length) {
    for (let i = 0; i < length; i++) {
      power += left[i] * left[i] + right[i] * right[i];
      if (++filled === block) {
        const over = 10 * Math.log10(power / (2 * block) + 1e-12) - settings.threshold_db, knee = settings.knee_db;
        // Soft knee: the ratio comes in gradually around the threshold.
        const curved = over > knee / 2 ? over : over > -knee / 2 ? (over + knee / 2) ** 2 / (2 * knee) : 0;
        const wanted = -curved * (1 - 1 / settings.ratio);
        state += (wanted - state) * (1 - Math.exp(-0.005 / (wanted < state ? settings.attack : settings.release)));
        step = (Math.pow(10, state / 20) - gain) / block;  // glide to the new gain over the next block
        filled = 0; power = 0;
      }
      gain += step;
      left[i] *= gain; right[i] *= gain;
    }
  };
}

const WORKLET_SOURCE = muteGain.toString() + makeSynth.toString() + makeCompressor.toString() + `
registerProcessor('brass', class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.synth = makeSynth(options.processorOptions.performance, sampleRate);
    this.playing = false;
    this.quanta = 0;
    this.port.onmessage = ({ data }) => {
      if ('performance' in data) this.synth = makeSynth(data.performance, sampleRate);
      if ('playing' in data) this.playing = data.playing;
      if ('seek' in data) this.synth.seek(data.seek);
      if ('param' in data) this.synth.params[data.param] = data.value;
      if ('mute' in data) this.synth.mute(data.mute, data.muted);
      if ('loop' in data) this.synth.setLoop(data.loop);
    };
  }
  process(inputs, outputs) {
    if (this.playing) this.synth.render(outputs[0], outputs[0][0].length);
    if (this.playing && this.quanta++ % 8 === 0) {
      this.port.postMessage({ seconds: this.synth.seconds, time: currentTime, ended: this.synth.ended });
    }
    return true;
  }
});
registerProcessor('bus-compressor', class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.compress = makeCompressor(options.processorOptions.settings, sampleRate);
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (input.length < 2) return true;
    output[0].set(input[0]); output[1].set(input[1]);
    this.compress(output[0], output[1], output[0].length);
    return true;
  }
});`;

// --- the room: image-source model of a small club, heard by a spaced pair of mics ---

const SPEED_OF_SOUND = 343;
const ROOM_SECONDS = 0.9;

// What one mic hears of one player: the direct sound as [delay in samples, gain], and the reflections.
function roomResponse(room, source, mic, sampleRate, random) {
  const length = Math.floor(ROOM_SECONDS * sampleRate);
  // Offsets from the mic, strengths and bounce counts of the mirror images along one axis.
  const axes = [0, 1, 2].map(axis => {
    const reach = Math.floor(ROOM_SECONDS * SPEED_OF_SOUND / (2 * room.size[axis])) + 1;
    const [near, far] = room.walls[axis], images = [];
    for (const flipped of [0, 1]) {
      for (let n = -reach; n <= reach; n++) {
        images.push({
          offset: (1 - 2 * flipped) * source[axis] + 2 * n * room.size[axis] - mic[axis],
          gain: near ** Math.abs(n - flipped) * far ** Math.abs(n),
          bounces: Math.abs(n - flipped) + Math.abs(n),
        });
      }
    }
    return images;
  });
  const farthest = ROOM_SECONDS * SPEED_OF_SOUND * 1.05;
  let direct = [0, 0];
  const reflected = new Float32Array(length);
  for (const x of axes[0]) for (const y of axes[1]) for (const z of axes[2]) {
    let distance = Math.sqrt(x.offset * x.offset + y.offset * y.offset + z.offset * z.offset);
    if (distance > farthest) continue;
    const gain = x.gain * y.gain * z.gain / distance, bounces = x.bounces + y.bounces + z.bounces;
    // Real walls are not mirrors: smear the later arrivals so they don't ring.
    if (bounces > 2) distance *= 1 + 0.012 * random.normal();
    const arrival = Math.round(distance / SPEED_OF_SOUND * sampleRate);
    if (arrival >= length) continue;
    if (bounces === 0) direct = [arrival, gain];
    else reflected[arrival] += gain;
  }
  // Later sound has hit more surfaces and left the bell off-axis, so it is duller.
  const response = new Float32Array(length);
  const edges = [0, 0.03, 0.08, 0.2, ROOM_SECONDS], cutoffs = [9000, 6000, 4000, 2800];
  cutoffs.forEach((cutoff, segment) => {
    const w = 2 * Math.PI * cutoff / sampleRate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2, a0 = 1 + alpha;
    const b0 = (1 - cos) / 2 / a0, b1 = (1 - cos) / a0, a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
    const begin = Math.floor(edges[segment] * sampleRate), finish = Math.floor(edges[segment + 1] * sampleRate);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = begin; i < length; i++) {
      const x = i < finish ? reflected[i] : 0;
      const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      response[i] += room.mic_rejection * y;  // the mics point at the horns, so sound from elsewhere is picked up weaker
    }
  });
  return { direct, reflected: response };
}

// --- createPlayer: the audio graph and its transport -------------------------------
// The returned object stands in for an <audio> element (currentTime, paused, ended, play,
// pause, play/pause events) and adds setParam, setMute, setLoop, setScore and the curves to draw from.

async function createPlayer(score, { offline = false } = {}) {
  let performance = performScore(score);
  const context = offline
    ? new OfflineAudioContext(2, Math.ceil(performance.duration * 44100), 44100)
    : new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
  const rate = context.sampleRate;
  const voiceCount = performance.voices.length;
  const random = makeRandom(7);

  function convolver(left, right) {
    const buffer = context.createBuffer(2, left.length, rate);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    const node = context.createConvolver();
    node.normalize = false;
    node.buffer = buffer;
    return node;
  }

  // The synth and the compressor: in a worklet where the page allows one, else on the main thread.
  const report = { seconds: 0, time: 0, ended: false };
  let post, synthNode, compressor = null, thread = 'worklet';
  const synthDataOf = ({ duration, hiss, rolloff, voices }) => ({ duration, hiss, rolloff, voices: voices.map(({ notes, ...voice }) => voice) });
  const synthData = synthDataOf(performance);
  try {
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
    const refused = new Promise((_, reject) => setTimeout(() => reject(new Error('worklet did not load')), 2000));
    await Promise.race([context.audioWorklet.addModule(url), refused]);
    synthNode = new AudioWorkletNode(context, 'brass', {
      numberOfInputs: 0, outputChannelCount: [voiceCount], processorOptions: { performance: synthData },
    });
    synthNode.port.onmessage = ({ data }) => Object.assign(report, data);
    post = message => synthNode.port.postMessage(message);
    if (score.master) {
      compressor = new AudioWorkletNode(context, 'bus-compressor', {
        outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { settings: score.master },
      });
    }
  } catch (error) {
    thread = 'main';
    let synth = makeSynth(synthData, rate);
    let playing = false;
    synthNode = context.createScriptProcessor(2048, 0, voiceCount);
    synthNode.onaudioprocess = event => {
      const outputs = Array.from({ length: voiceCount }, (_, i) => event.outputBuffer.getChannelData(i));
      if (playing) synth.render(outputs, outputs[0].length);
      else outputs.forEach(out => out.fill(0));
      if (playing) Object.assign(report, { seconds: synth.seconds, time: context.currentTime, ended: synth.ended });
    };
    post = message => {
      if ('performance' in message) synth = makeSynth(message.performance, rate);
      if ('playing' in message) playing = message.playing;
      if ('seek' in message) synth.seek(message.seek);
      if ('param' in message) synth.params[message.param] = message.value;
      if ('mute' in message) synth.mute(message.mute, message.muted);
      if ('loop' in message) synth.setLoop(message.loop);
    };
    if (score.master) {
      const compress = makeCompressor(score.master, rate);
      compressor = context.createScriptProcessor(2048, 2, 2);
      compressor.onaudioprocess = event => {
        const left = event.outputBuffer.getChannelData(0), right = event.outputBuffer.getChannelData(1);
        left.set(event.inputBuffer.getChannelData(0));
        right.set(event.inputBuffer.getChannelData(1));
        compress(left, right, left.length);
      };
    }
  }

  // Each voice from its own spot in the room: the direct sound, plus reflections that can be turned up or down.
  const splitter = context.createChannelSplitter(voiceCount);
  synthNode.connect(splitter);
  const mixBus = context.createGain();
  const hallSend = context.createGain();
  const reflectionGains = score.parts.map((part, i) => {
    const mics = score.room.mics.map(mic => roomResponse(score.room, part.position, mic, rate, random));
    const directLength = Math.max(...mics.map(mic => mic.direct[0])) + 1;
    const directOnly = mic => { const out = new Float32Array(directLength); out[mic.direct[0]] = mic.direct[1]; return out; };
    const direct = convolver(directOnly(mics[0]), directOnly(mics[1]));
    const reflected = convolver(mics[0].reflected, mics[1].reflected);
    const reflectionGain = context.createGain(), stem = context.createGain(), send = context.createGain();
    splitter.connect(direct, i);
    splitter.connect(reflected, i);
    direct.connect(stem);
    reflected.connect(reflectionGain).connect(stem);
    stem.connect(mixBus);
    send.gain.value = part.hall ?? 1;
    stem.connect(send).connect(hallSend);
    return reflectionGain;
  });

  let hallGain = null, bassShelf = null;
  const master = score.master;
  if (master) {
    // A long, dark, wide tail to sit behind the modelled room.
    const seconds = 2.4, predelay = 0.035, length = Math.floor((seconds * 1.2 + predelay) * rate);
    const tails = [0, 1].map(() => {
      const tail = new Float32Array(length);
      const lowCut = 1 - Math.exp(-2 * Math.PI * 250 / rate), highCut = 1 - Math.exp(-2 * Math.PI * 5500 / rate);
      let low = 0, high = 0, energy = 0;
      for (let i = 0; i < length; i++) {
        high += (random.normal() - high) * highCut;
        low += (high - low) * lowCut;
        const t = i / rate - predelay;
        tail[i] = t < 0 ? 0 : (high - low) * Math.exp(-6.91 * t / seconds);
        energy += tail[i] * tail[i];
      }
      return tail.map(x => x / Math.sqrt(energy));
    });
    hallGain = context.createGain();
    hallGain.gain.value = master.hall;
    hallSend.connect(convolver(tails[0], tails[1])).connect(hallGain).connect(mixBus);

    const rumble = context.createBiquadFilter();  // nothing useful lives below the tuba
    rumble.type = 'highpass'; rumble.frequency.value = 28; rumble.Q.value = -3.01;
    // Weight, a dip where brass turns harsh, and air.
    const eq = [['lowshelf', 110, master.bass], ['peaking', 3000, -1.5], ['highshelf', 9000, 1.5]].map(([type, freq, gain]) => {
      const filter = context.createBiquadFilter();
      filter.type = type; filter.frequency.value = freq; filter.gain.value = gain; filter.Q.value = 1;
      return filter;
    });
    bassShelf = eq[0];
    const level = context.createGain();
    level.gain.value = master.gain;
    // A little tape-style saturation. The table spans -4..4 so peaks above full scale still land on the curve.
    const tape = context.createWaveShaper(), intoTape = context.createGain();
    tape.curve = Float32Array.from({ length: 4097 }, (_, i) => Math.tanh(master.drive * (i / 2048 - 1) * 4) / master.drive);
    intoTape.gain.value = 0.25;
    mixBus.connect(rumble).connect(compressor).connect(eq[0]).connect(eq[1]).connect(eq[2]).connect(level)
      .connect(intoTape).connect(tape).connect(context.destination);
  } else {
    mixBus.connect(context.destination);
  }

  const listeners = { play: [], pause: [] };
  const emit = name => listeners[name].forEach(listener => listener());
  let paused = true, ended = false, restingAt = 0, loop = null;

  function position() {
    if (paused) return restingAt;
    const seconds = report.seconds + (context.currentTime - report.time);
    return Math.min(seconds, loop ? loop[1] : performance.duration);
  }
  function stop(atEnd) {
    restingAt = atEnd ? performance.duration : position();
    paused = true; ended = atEnd;
    post({ playing: false });
    emit('pause');
  }

  // The curves a visualizer draws from, 30 frames a second.
  const VISUAL_RATE = 30, visualStep = CONTROL_RATE / VISUAL_RATE;
  const sampled = (length, value) => Array.from({ length: Math.floor(length / visualStep) }, (_, i) => value(Math.floor(i * visualStep)));
  const visualOf = performance => ({
    rate: VISUAL_RATE,
    duration: performance.duration,
    rolloff: performance.rolloff,
    bars: performance.bars,
    voices: performance.voices.map(voice => {
      const c = voice.curves, n = c.pitch.length;
      return {
        instrument: voice.instrument, bell: voice.bell,
        pitch: sampled(n, i => c.pitch[i] + c.wobble[i] + c.jitter[i]),
        level: sampled(n, i => c.level[i]),
        corner: sampled(n, i => cornerAt(voice, i)),
        breath: sampled(n, i => c.inhale[i]),
        mute: sampled(n, i => c.mute[i]),
        plunger: sampled(n, i => c.plunger[i]),
        notes: voice.notes.map(note => [note.start, note.end, note.pitch, note.flags]),
      };
    }),
  });
  let visual = visualOf(performance);
  // What has been set on the synth, so a synth made for another score can be set the same way.
  const sentParams = {}, sentMutes = {};

  return {
    context, thread,
    get visual() { return visual; },
    get duration() { return performance.duration; },
    voices: performance.voices.map(voice => voice.instrument),
    get paused() { return paused; },
    get ended() { return ended; },
    get currentTime() {
      if (!paused && report.ended) stop(true);
      return position();
    },
    set currentTime(seconds) {
      restingAt = Math.min(Math.max(seconds, 0), performance.duration);
      Object.assign(report, { seconds: restingAt, time: context.currentTime, ended: false });
      ended = false;
      post({ seek: restingAt });
    },
    async play() {
      if (!paused) return;
      if (!offline && context.state === 'suspended') await context.resume();
      if (ended) { restingAt = 0; ended = false; }
      Object.assign(report, { seconds: restingAt, time: context.currentTime, ended: false });
      post({ seek: restingAt });
      post({ playing: true });
      paused = false;
      emit('play');
    },
    pause() { if (!paused) stop(false); },
    addEventListener(name, listener) { listeners[name].push(listener); },
    setParam(name, value) {
      if (name === 'room') reflectionGains.forEach(gain => gain.gain.setTargetAtTime(value, context.currentTime, 0.03));
      else if (name === 'hall') { if (hallGain) hallGain.gain.setTargetAtTime(value, context.currentTime, 0.03); }
      else if (name === 'bass') { if (bassShelf) bassShelf.gain.setTargetAtTime(value, context.currentTime, 0.03); }
      else { sentParams[name] = value; post({ param: name, value }); }
    },
    setMute(index, muted) { sentMutes[index] = muted; post({ mute: index, muted }); },
    // Repeats [start, end] in seconds until cleared with null.
    setLoop(range) {
      loop = range;
      post({ loop: range });
    },
    // Plays another score from the current position. It must be for the same players in the same room;
    // the dials, mutes and loop carry over.
    setScore(next) {
      const seconds = position();
      performance = performScore(next);
      visual = visualOf(performance);
      post({ performance: synthDataOf(performance) });
      for (const [name, value] of Object.entries(sentParams)) post({ param: name, value });
      for (const [index, muted] of Object.entries(sentMutes)) post({ mute: Number(index), muted });
      post({ loop });
      if (!ended) this.currentTime = seconds;
    },
  };
}
