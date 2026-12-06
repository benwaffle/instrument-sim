// A slow ballad in D minor for two trumpets over two horns and a tuba: long tones,
// sighing resolutions, and one climb to a high B flat. The second trumpet mostly shadows
// the lead a third or a sixth below and lays out for the quiet pickups. The tuba holds
// the roots and the horns the inner notes of each chord; they breathe every two bars.
//
// Each bar is a list of [beat in bar, note, length in beats, velocity, flags].
// flags: s = slurred from the previous note, v = wide vibrato, g = scoop up into the note,
//        c = crescendo through the note, d = die away, h = breathy,
//        b = sag most of a semitone mid-note and climb back

const LEAD = [
    [[3, 'A4', 1, 70, 'h']],
    [[0, 'D5', 2.5, 78, 'scv'], [2.5, 'E5', 0.5, 78, 's'], [3, 'F5', 1, 86, 's']],
    [[0, 'E5', 0.5, 80, 's'], [0.5, 'D5', 2.5, 76, 'svd']],
    [[0.5, 'D5', 0.5, 72, ''], [1, 'G5', 2, 94, 'sgv'], [3, 'F5', 0.5, 84, 's'], [3.5, 'D5', 0.5, 78, 's']],
    [[0, 'E5', 2, 86, 'sbv'], [2, 'C#5', 1.8, 78, 'svd']],
    [[0.5, 'A4', 0.5, 70, 'h'], [1, 'D5', 0.5, 80, 's'], [1.5, 'F5', 0.5, 88, 's'], [2, 'A5', 2, 94, 'scv']],
    [[0, 'Bb5', 2.5, 100, 'sv'], [2.5, 'A5', 0.5, 96, 's'], [3, 'G5', 0.5, 92, 's'], [3.5, 'F5', 0.5, 86, 'sd']],
    [[0.5, 'E5', 0.5, 84, ''], [1, 'G5', 1, 100, 'sgv'], [2, 'F5', 0.5, 90, 's'], [2.5, 'E5', 1.5, 86, 'sbv']],
    [[0, 'D5', 1.5, 84, 's'], [1.5, 'C#5', 1, 78, 's'], [2.5, 'E5', 0.5, 80, 's'], [3, 'A4', 1, 72, 'sd']],
    [[1, 'A4', 1, 66, 'h'], [2, 'D5', 2, 74, 'scv']],
    [[0, 'F5', 1.5, 86, 'sv'], [1.5, 'E5', 0.5, 78, 's'], [2, 'D5', 1, 74, 's'], [3, 'Bb4', 1, 68, 'sd']],
    [[0.5, 'A4', 0.5, 66, 'h'], [1, 'C#5', 0.5, 72, 's'], [1.5, 'E5', 0.5, 78, 's'], [2, 'G5', 1.5, 90, 'sv'], [3.5, 'F5', 0.5, 80, 's']],
    [[0, 'E5', 2, 78, 'sbv'], [2, 'D5', 5, 72, 'svd']],
  ];

const SECOND = [
    [],
    [[0, 'F4', 2.5, 70, 'cv'], [2.5, 'G4', 0.5, 70, 's'], [3, 'A4', 1, 78, 's']],
    [[0, 'G4', 0.5, 72, 's'], [0.5, 'Bb4', 2.5, 70, 'svd']],
    [[0.5, 'Bb4', 2.5, 76, 'v'], [3, 'A4', 0.5, 76, 's'], [3.5, 'Bb4', 0.5, 72, 's']],
    [[0, 'C#5', 2, 78, 'sv'], [2, 'A4', 1.8, 70, 'svd']],
    [[1, 'F4', 0.5, 72, ''], [1.5, 'A4', 0.5, 80, 's'], [2, 'F5', 2, 86, 'scv']],
    [[0, 'D5', 2.5, 90, 'sv'], [2.5, 'F5', 0.5, 88, 's'], [3, 'E5', 0.5, 82, 's'], [3.5, 'D5', 0.5, 76, 'sd']],
    [[0.5, 'Bb4', 1.5, 84, 'v'], [2, 'A4', 0.5, 82, 's'], [2.5, 'G4', 1.5, 78, 'sv']],
    [[0, 'Bb4', 1.5, 76, 's'], [1.5, 'A4', 1, 72, 's'], [2.5, 'G4', 0.5, 72, 's'], [3, 'E4', 1, 66, 'sd']],
    [[2, 'F4', 2, 66, 'cv']],
    [[0, 'D5', 1.5, 78, 'sv'], [1.5, 'C5', 0.5, 72, 's'], [2, 'Bb4', 1, 68, 's'], [3, 'G4', 1, 62, 'sd']],
    [[1, 'A4', 0.5, 66, ''], [1.5, 'C#5', 0.5, 72, 's'], [2, 'E5', 1.5, 82, 'sv'], [3.5, 'D5', 0.5, 74, 's']],
    [[0, 'C#5', 2, 72, 'sv'], [2, 'A4', 2, 66, 'sv'], [4, 'F4', 3, 64, 'svd']],
  ];

// The second trumpet with suspensions against the lead: it holds a note over while the lead moves on, so the two
// rub a second or a seventh apart until one of them steps down. Bars 2 to 3 and 4 to 5 hold over the bar line,
// bar 8 moves to A early so the lead's G is the one left hanging, and bar 11 holds C under the lead's D.
const SECOND_SUSPENDED = [
    [],
    [[0, 'F4', 2.5, 70, 'cv'], [2.5, 'G4', 0.5, 70, 's'], [3, 'A4', 0.5, 76, 's'], [3.5, 'C5', 2, 78, 's']],
    [[1.5, 'Bb4', 1.5, 70, 'svd']],
    [[0.5, 'Bb4', 2.5, 76, 'v'], [3, 'D5', 2, 80, 's']],
    [[1, 'C#5', 1, 74, 's'], [2, 'A4', 1.8, 70, 'svd']],
    [[1, 'F4', 0.5, 72, ''], [1.5, 'A4', 0.5, 80, 's'], [2, 'F5', 2, 86, 'scv']],
    [[0, 'D5', 2.5, 90, 'sv'], [2.5, 'F5', 0.5, 88, 's'], [3, 'E5', 0.5, 82, 's'], [3.5, 'D5', 0.5, 76, 'sd']],
    [[0.5, 'Bb4', 1, 84, 'v'], [1.5, 'A4', 1, 82, 's'], [2.5, 'G4', 1.5, 78, 'sv']],
    [[0, 'Bb4', 1.5, 76, 's'], [1.5, 'A4', 1, 72, 's'], [2.5, 'G4', 0.5, 72, 's'], [3, 'E4', 1, 66, 'sd']],
    [[2, 'F4', 2, 66, 'cv']],
    [[0, 'D5', 1.5, 78, 'sv'], [1.5, 'C5', 1, 74, 's'], [2.5, 'Bb4', 0.5, 68, 's'], [3, 'G4', 1, 62, 'sd']],
    [[1, 'A4', 0.5, 66, ''], [1.5, 'C#5', 0.5, 72, 's'], [2, 'E5', 1.5, 82, 'sv'], [3.5, 'D5', 0.5, 74, 's']],
    [[0, 'C#5', 2, 72, 'sv'], [2, 'A4', 2, 66, 'sv'], [4, 'F4', 3, 64, 'svd']],
  ];

const HORN_HIGH = [
    [],
    [[0, 'A3', 7.6, 68, 'd']],
    [],
    [[0, 'Bb3', 4, 70, '']],
    [[0, 'G3', 3.6, 70, 'sd']],
    [[0, 'A3', 4, 74, 'c']],
    [[0, 'Bb3', 3.6, 82, 's']],
    [[0, 'Bb3', 4, 74, '']],
    [[0, 'G3', 3.6, 70, 'sd']],
    [[0, 'A3', 4, 64, '']],
    [[0, 'Bb3', 3.6, 66, 'sd']],
    [[0, 'G3', 6, 68, '']],
    [[2, 'F3', 5, 66, 'sd']],
  ];

const HORN_LOW = [
    [],
    [[0, 'F3', 7.6, 66, 'd']],
    [],
    [[0, 'F3', 4, 68, '']],
    [[0, 'E3', 3.6, 68, 'sd']],
    [[0, 'F3', 7.6, 72, 'c']],
    [],
    [[0, 'G3', 4, 72, '']],
    [[0, 'E3', 3.6, 68, 'sd']],
    [[0, 'F3', 7.6, 62, 'd']],
    [],
    [[0, 'C#3', 6, 66, '']],
    [[2, 'D3', 5, 64, 'sd']],
  ];

const TUBA = [
    [],
    [[0, 'D2', 4, 74, '']],
    [[0, 'Bb1', 3.6, 72, 'sd']],
    [[0, 'G1', 4, 74, '']],
    [[0, 'A1', 3.6, 74, 'sd']],
    [[0, 'D2', 4, 78, 'c']],
    [[0, 'Bb1', 3.6, 86, 's']],
    [[0, 'E2', 4, 78, '']],
    [[0, 'A1', 3.6, 74, 'sd']],
    [[0, 'D2', 4, 68, '']],
    [[0, 'Bb1', 2, 72, 's'], [2, 'G1', 1.6, 70, 'sd']],
    [[0, 'A1', 6, 72, '']],
    [[2, 'D2', 5, 70, 'sd']],
  ];

// The trumpets play the opening and the close with mutes in, and take them out for the climb in bars 6 to 9.
const MUTED = [[0, 20], [36.5, 60]];

const BALLAD = {
  // Each part has its notes and:
  //   position         where the player stands in the room, metres
  //   tone, air        how loud its tone and its breath noise sit in the mix
  //   brightness       how bright the horn is next to the model's default
  //   bell             Hz below which its bell radiates poorly; lower for bigger horns
  //   vibrato          scales its vibrato depth
  //   level_smoothing  its own attack speed, in place of the score's
  //   hall             how much of it is sent to the hall reverb
  //   muted            passages played with a mute in the bell, each [from, to] in beats from the start
  parts: [
    { instrument: 'trumpet', notes: LEAD, position: [3.5, 2.6, 1.5], tone: 1.5, air: 1.0, brightness: 1.48, bell: 1660,
      vibrato: 0.5, muted: MUTED, hall: 0.7 },
    { instrument: 'trumpet', notes: SECOND, position: [3.5, 4.0, 1.5], tone: 1.75, air: 0.7, brightness: 1.3, bell: 1660,
      vibrato: 0.5, muted: MUTED, hall: 0.7 },
    { instrument: 'horn', notes: HORN_HIGH, position: [1.6, 1.7, 1.4], tone: 0.82, air: 0.12, brightness: 0.81, bell: 450,
      vibrato: 0.4, level_smoothing: 0.05 },
    { instrument: 'horn', notes: HORN_LOW, position: [1.6, 4.9, 1.4], tone: 1.14, air: 0.12, brightness: 0.81, bell: 450,
      vibrato: 0.4, level_smoothing: 0.05 },
    { instrument: 'tuba', notes: TUBA, position: [1.2, 3.3, 1.2], tone: 0.5, air: 0.36, brightness: 0.74, bell: 160,
      vibrato: 0.2, level_smoothing: 0.05, hall: 0.35 },
  ],
  bpm: 58,
  ritard_from: 40,         // beat where the tempo starts to ease off
  softest_velocity: 60,
  vibrato_rate: 4.9,       // Hz
  vibrato_depth: 0.36,     // semitones either way on a note marked v
  vibrato_bloom: 0.55,     // fraction of a held note over which its vibrato widens
  level_smoothing: 0.016,  // seconds; how fast the air pressure can change, so how hard attacks are
  slur_time: 0.018,        // seconds; how long the pitch takes to move between slurred notes
  slur_width: 0.03,        // seconds; how long the muffled half-valve moment of a slur lasts
  slur_dip: 0.12,          // how far the level drops in that moment
  legato_blend: 0.3,       // seconds over which a slurred note grows out of the level the last one ended at
  inhale_gain: 0.004,      // how loud each inhale is
  inhale_gap: 0.22,        // seconds before the phrase that the inhale stops
  inhale_sweep: 0.3,       // how far the inhale's pitch rises
  hiss: 0.006,             // how much air rides on the tone
  rolloff: 2.9,            // how steeply the harmonics fall away above a horn's brightness corner; lower is buzzier
  valve_noise: 0.2,        // scales the rush and click of each slurred note change
  // A small club heard by a spaced pair of mics. walls: reflection strength of the wall
  // at 0 and of the far wall, per axis; the floor is carpeted.
  room: {
    size: [9.0, 6.5, 3.2],
    mics: [[5.0, 2.95, 1.4], [5.0, 3.65, 1.4]],
    walls: [[0.88, 0.88], [0.88, 0.85], [0.7, 0.82]],
    mic_rejection: 0.6,
  },
  master: {
    hall: 0.53,                                                             // hall reverb level
    bass: 3,                                                                // dB of low shelf under 110 Hz
    threshold_db: -18, ratio: 2.2, knee_db: 6, attack: 0.025, release: 0.35,  // bus compressor
    gain: 1.2,                                                              // lands the mix near -14 LUFS
    drive: 1.5,                                                             // tape-style saturation
  },
};

// The ballad again with the second trumpet's suspensions; everything else is the same.
const BALLAD_SUSPENDED = {
  ...BALLAD,
  parts: BALLAD.parts.map(part => (part.notes === SECOND ? { ...part, notes: SECOND_SUSPENDED } : part)),
};

const VERSIONS = { original: BALLAD, suspensions: BALLAD_SUSPENDED };
