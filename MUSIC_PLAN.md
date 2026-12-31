# Iron Hunger audio plan

Three phases, cheapest and highest payoff first. Everything is generated in code with the Web Audio API and the browser's speech engine: no audio files, no samples, nothing borrowed. It lives in `js/audio.js`.

| Phase | What | Status |
|---|---|---|
| 1 | Sound effects | Done, see `js/audio.js` |
| 2 | Voice replies | ~20 min |
| 3 | Music | ~1 hour |

## What phase 1 left in place

- `startAudio()` builds the audio graph on the first click or key press: everything goes to `audio.master`, then a limiter.
- `tone()` and `hiss()` are the building blocks, `placeSound()` pans and fades by screen position, and `SOUNDS` holds every effect.
- Switches live in the Options panel. For voice and music, add a line each to `OPTIONS` in `js/options.js`. Music needs its own gain node beside `audio.master`, so the Sound effects switch doesn't mute it.
- Older names below map to: `command()` is `issueOrder()`, `click()` is `handleClick()`, `hurt()` is `damage()`, `die()` is `destroy()`, `computeFog()` is `updateFog()`, `K` is `UNIT_TYPES`.

## Phase 2: voice replies

Uses `speechSynthesis` (built into Safari and Chrome on macOS; Siri-quality voices sound best).

1. On start, load `speechSynthesis.getVoices()`; Chrome fills it in asynchronously, so also listen for the `voiceschanged` event. Prefer English voices. Give each roster slot its own voice, `rate` and `pitch`:
   - Hare: quick and higher pitched (rate 1.15, pitch 1.2)
   - Bulwark: slow and deep (rate 0.85, pitch 0.6)
   - Lancer: calm (rate 1.0, pitch 0.9)
   - Mortar: clipped (rate 1.1, pitch 0.8)
2. Line pools, all original wording, chosen at random:
   - Move: "Moving." / "On my way." / "Relocating." / "Copy, heading out."
   - Attack: "Target locked." / "Engaging." / "Weapons free." / "I see it."
   - Selected: "Standing by." / "Ready." / "Go ahead."
   - Low health (first time under 35%): "Armor's failing!" / "Taking heavy damage!"
   - Death, spoken by another mech: "We lost the Hare!" (use the unit's `K[type].n`)
   - Contact (first enemy sighted in a while): "Contact!" / "Hostiles ahead."
3. Rules so it doesn't get annoying:
   - Only one line plays at a time: call `speechSynthesis.cancel()` before an important line (death or low health) and skip routine lines while something is still speaking.
   - Wait at least 2.5 s between routine lines.
   - When the order goes to the whole group, only the first selected mech answers.
4. Optional "radio" feel: speech can't be routed through Web Audio, so play a short static burst (bandpassed noise, 60 ms) before and after each line instead.
5. Calls go in `command()`, `click()` (on selecting a mech), `hurt()` (low-health check), `die()` and `computeFog()` (contact: an enemy turned visible after none were visible for 10 s).

## Phase 3: music

An original generative score, scheduled ahead of time so it never stutters.

1. **Scheduler.** A standard look-ahead loop: `setInterval` every 25 ms schedules any notes falling in the next 100 ms using `ac.currentTime`. Tempo 92 BPM, 16th-note grid, 4-bar phrases.
2. **Scale.** D minor pentatonic over a low D pedal note. A bar-by-bar chord cycle `i – VI – III – VII` (Dm, B♭, F, C), shifted down an octave for the bass.
3. **Layers**, each with its own gain so they can fade in and out:
   - **Pad:** two slightly detuned sawtooth waves per chord note, through a lowpass at 600 Hz that slowly opens and closes (an LFO at 0.05 Hz). Long attack and release. Always on.
   - **Pulse:** a quiet plucked triangle arpeggio in 8ths, picking random chord tones with a fixed per-phrase seed so it repeats like a motif. Scouting and combat.
   - **Bass:** square wave through a lowpass, root note on beats 1 and 3, with an occasional pick-up note. Combat only.
   - **Drums:** kick (sine from 120 to 45 Hz), snare (noise through a bandpass plus a 180 Hz tone), hats (high-passed noise ticks). Combat only, with a simple pattern plus random fills every 4th bar.
4. **Intensity states**, driven by the game and checked every 0.5 s in `update()`:
   - `calm`: no visible enemies and nothing hurt in the last 8 s. Pad only.
   - `alert`: an enemy is visible, or any unit is targeted. Pad and pulse.
   - `combat`: any shot fired in the last 4 s. All layers.
   - Change state only on a bar line, and fade layers over 1 bar with `linearRampToValueAtTime` so the changes sound musical.
5. **Briefing and end screens.** The briefing plays a slow pad with no drums. On victory or defeat, stop the loop on the next bar and let the phase 1 stinger play.
6. **Ducking.** While speech or an explosion is playing, lower `musicBus` by about 4 dB for 0.6 s so the music doesn't drown them out.
7. **Performance.** Reuse nodes where you can and stop each oscillator right after its release. Check that the music stays smooth with 20+ units fighting on screen.

## Done when

- Each toggle works on its own and stays set after a reload.
- With all three on, a firefight is loud but every weapon can still be told apart, and voice lines are always audible.
- No sound plays before the first click.
- Frame rate is the same with audio on and off.
