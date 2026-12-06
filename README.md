# instrument-sim

A one-minute brass ballad (two trumpets, two horns, a tuba) synthesized from scratch in the browser. No samples and no audio files: the page computes the sound while it plays.

## Run it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Press **Play**. **Original** and **Suspensions** switch between two versions of the piece as it plays: in the second, the second trumpet holds notes over against the lead. **Waves**, **Score** and **Bells** switch the visualization. Waves draws the actual wave each horn is making, rebuilt from its harmonics, with the last three seconds receding behind it. **Mix** opens a panel where you can:

- switch each instrument on or off
- loop a section (`[` and `]` set the loop's start and end at the playhead, `l` toggles it)
- move the tone sliders (brassiness, vibrato and breath, for all five horns) and the room, hall and bass levels while it plays
- choose the mute the trumpets use in their muted passages: plunger (which opens into a wah on held notes), harmon, cup or none
- in the Waves view, turn the melody lines on or off, change the angle the waves' history recedes at, and move the horns closer together
- copy the current slider values as JSON

## How it works

All five instruments are the same model with different settings (bell size, brightness, vibrato, attack speed).

1. **Score** (`ballad.js`): bars of notes with a velocity and articulation flags (slur, scoop, bend, crescendo), plus the settings for each part, the room and the master chain.
2. **Performance** (`brass.js`, `flatten` and `perform`): turns each part into control curves the way a player would shape them: pitch with slur glides, bends, vibrato and drift; blowing level with swells, tapers and breaths; and how open the tone is.
3. **Tone** (`makeSynth`): additive synthesis, one sine per harmonic. The harder the player blows, the higher the spectrum's roll-off corner climbs, so louder is brighter. A bell high-pass thins the low harmonics, each harmonic wanders a little, and filtered noise adds breath, valve and inhale sounds. Runs in an AudioWorklet.
4. **Room and master** (`roomResponse`, `createPlayer`): each player gets an image-source impulse response for their spot in a small club, as heard by a spaced pair of mics. Then a hall reverb, bus compressor, EQ and a little saturation.

## Files

- `index.html`: the page, transport, mix panel and the three visualizations (Waves, Score and Bells)
- `brass.js`: the synth and player
- `ballad.js`: the piece, in both versions
