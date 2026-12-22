# Ironfall audio plan

Three phases, cheapest and highest payoff first. Everything is generated in code with the Web Audio API and the browser's speech engine: no audio files, no samples, nothing borrowed. All of it lives in `index.html`.

| Phase | What | Estimate |
|---|---|---|
| 1 | Sound effects | ~45 min |
| 2 | Voice replies | ~20 min |
| 3 | Music | ~1 hour |

## Groundwork (do this first, ~10 min)

1. Create the audio context lazily inside the **Deploy lance** click handler (`msg.addEventListener('click', …)`). Browsers only allow audio to start from a user click.
   ```js
   let ac,master,sfxBus,musicBus;
   function initAudio(){if(ac)return;ac=new AudioContext();master=ac.createGain();master.connect(ac.destination);
    sfxBus=ac.createGain();musicBus=ac.createGain();sfxBus.connect(master);musicBus.connect(master);musicBus.gain.value=.35}
   ```
2. Add a small mixer to the top-right `#stat` panel: three toggles, **SFX**, **Voice** and **Music**, as 44px buttons. Save their on/off state in `localStorage` (wrap it in try/catch). Apply each toggle by setting the gain on its bus, not by skipping calls.
3. Add one shared white-noise buffer that is created once and reused. Explosions, dust and thuds all use it.
   ```js
   const noiseBuf=()=>{const b=ac.createBuffer(1,ac.sampleRate,ac.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return b};
   ```
4. Add positional sound: `at(x,y)` projects a world point with `iso()` and compares it with the camera centre. It returns `{pan, vol}`. Pan runs from −1 to 1 across the screen width. Volume fades with distance from the screen centre and is 0 beyond about 1.5 screen widths. Every effect goes through a `StereoPannerNode` and a gain set from these values.
5. Add a voice limiter: no more than about 24 sounds at once, and at most one footstep per unit every 0.15 s. This stops the mortar and machine guns from turning into noise.

## Phase 1: sound effects

One small function per sound, each called from a place that already exists in the code:

| Sound | Called from | How it's made |
|---|---|---|
| Footstep thud | `dust(u,k)` | Noise burst through a lowpass at 120–300 Hz (lower for bigger `k.size`), 80 ms decay, plus a sine dropping from 70 to 40 Hz for heavy mechs |
| Machine gun (Hare, raiders) | `fire()` when `!k.big && !k.beam && !k.arc` | 30 ms of noise through a bandpass at 2 kHz with a fast decay; vary the pitch ±10% per shot |
| Autocannon (Bulwark, tanks, bunker) | `fire()` when `k.big` | Noise through a lowpass at 900 Hz plus a square wave dropping from 160 to 60 Hz, 180 ms |
| Laser (Lancer) | `fire()` when `k.beam` | Sawtooth sweeping from 1800 to 300 Hz in 250 ms, through a bandpass with a small delay echo (feedback 0.3) |
| Mortar launch | `fire()` when `k.arc` | Low "thoomp": sine from 90 to 45 Hz, 300 ms |
| Mortar whistle | shell in flight | Sine falling from 1400 to 600 Hz over the shell's flight time (`s.D / s.sp`); start it in `fire()`, it stops when the shell lands |
| Impact (small) | `spark()` | 20 ms of high-passed noise, very quiet |
| Explosion | `boom()` | Noise through a lowpass that sweeps from 3 kHz to 200 Hz over 0.8 s, plus a sine at 50 Hz; scale length and volume with `s` (unit size) |
| Repair crate | the `crates.filter` pickup | Two rising sine notes (660 Hz, then 990 Hz), 80 ms each |
| Order acknowledged | `command()` | Short UI blip: 1200 Hz sine for 40 ms (move) or 800 Hz for 40 ms (attack) |
| Bunker alarm | first time the bunker's `hurt()` fires | Two-tone siren (600 / 800 Hz square wave, quiet), loops 3 times |
| Victory / defeat stinger | `end(win)` | Rising major arpeggio on a triangle wave / falling minor phrase |

Steps:
1. Write a helper `env(gainNode, attack, decay, peak)` that schedules gain ramps on `ac.currentTime`.
2. Write a helper `tone(type, f0, f1, dur, vol, x, y)` (oscillator, frequency ramp, envelope, panner) and `hiss(filterType, freq0, freq1, dur, vol, x, y)` (noise source, filter sweep, envelope, panner). Every sound in the table is one or two calls to these.
3. Add the calls at the places listed. Pass world `x, y` so the sound comes from the right side of the screen.
4. Play only effects from things the player can see or hear: player units always; enemies only if `seen(u)`. This gives a fair warning when an unseen shooter's shot lands nearby.
5. Test: deploy, walk the Bulwark next to the Hare and check that the thuds sound clearly different; fire the mortar at a turret and check that the whistle lines up with the landing.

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
