# Straight Face

**Three truths. One lie. An acting coach that reads your live pulse, breathing and face, and listens to how your voice sounds.**

Built for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09) (Best Game or Interactive Experience).

You say four things about yourself on camera: three true, one a lie. Nothing is typed. The app reads you with the Presage SmartSpectra SDK while you speak. It also listens through the microphone: the pitch and loudness of your voice count in the guess, and your words are written down only as labels. Your three truths become your own baseline. The app guesses which line was the lie by finding the one where you differ from yourself. Then it shows you what stood out ("held your breath for 2.1 s", "took 1.8 s to start speaking"), gives you **one** fix, and lets you retake the line to see whether the tell shrinks and your believability score rises.

It is a coach for actors, poker players and anyone preparing for an interview or a talk.

| | |
|---|---|
| ![Title screen](docs/screens/1-title.png) | ![A take: breathing, pulse and face signals](docs/screens/2-take-demo.png) |
| ![The reveal](docs/screens/3-reveal-demo.png) | ![Director's notes: tells and one fix](docs/screens/4-notes-demo.png) |

*Screenshots are from the built-in demo mode (simulated signals, stamped DEMO). The contest video shows live mode.*

> **It is not a lie detector.** It reads signs of effort and stress, and those are not the same as lying. It cannot know what is true. It is not a medical device and makes no health claims.

## Run it

You need **Windows 10 or 11, x64** (tested on Windows 10 only; macOS Apple Silicon and Linux x64 should also work, untested), **Node.js 22.12 or newer** (24 recommended; Electron 45 asks for 22.12), about **1.5 GB of free disk**, a **webcam**, a **microphone** (the webcam's is fine) and a free **Presage API key**.

Clone this repository with Git, or use **Code > Download ZIP** on GitHub and unpack it. Then open a terminal in its folder:

```
npm install
copy .env.example .env
```

`copy` works in PowerShell and Command Prompt. In Git Bash, macOS or Linux use `cp .env.example .env`.

Open `.env` (for example with `notepad .env`) and paste your key from <https://physiology.presagetech.com> after the `=` sign:

```
PRESAGE_API_KEY=your_key_here
```

Then:

```
npm start
```

- `npm install` puts about 900 MB in `node_modules` and compiles nothing. Most of it is the SDK's native runtime for all platforms (about 340 MB) and the speech-to-text runtime (about 470 MB).
- The first `npm start` prints `Downloading Electron binary...` and fetches Electron itself, one time (about 160 MB on Windows). Wait for the window.
- The speech model (Whisper base.en, 76 MB) comes with the repository, in `models/` (the clone downloads about 48 MB because of it). Nothing more is downloaded for it and the speech part works offline. If that folder is ever missing, the first live start fetches the same files once from huggingface.co (no account): the start button then reads "Getting the voice model, 76 MB, one time…", and the app waits 3 minutes at most before it plays that session without the microphone. `npm run voice-model` fetches the model ahead of time, with no time limit.
- **No key or no camera?** Press **Try demo mode instead** on the consent screen. Demo mode plays an invented performer with simulated signals and four pre-written lines, so you can see every screen. It uses no camera and no microphone, so it does **not** show the speech-to-text part or the warm-up guide. It is clearly stamped DEMO and is not a reading of anyone. The demo performer is easy to read on purpose and its retakes are scripted to improve, so the demo shows how the game flows, not how well it guesses. `npm test` and `npm run accuracy` need no key either.
- **Speaking your own lines** and seeing them written down needs live mode, and live mode needs your own free Presage key. Every tester uses their own key. Never share a `.env` file.
- Internet is required in live mode: the SDK signs in to Presage with your key. Live mode uses the Presage credits of your account.
- To stop, press **End session** (top right) or close the window. Both turn off the SDK, the camera and the microphone, and nothing of the round is kept.

### If something goes wrong

In live mode the warm-up tells you what it needs: the card on the right names one thing to fix, and the short line under your picture repeats it.

| You see | Do this |
|---|---|
| "Sit back until your shoulders reach the line." (under the picture: "Shoulders on the line") | Sit back until your shoulders and upper chest are in the picture. Breathing is read from the chest and shoulders. |
| "Too close. Sit back until your head fits the outline." or "Too far. Move closer until your head fills the outline." | About an arm's length from the camera. Your head belongs inside the dashed oval. |
| "Too dark. Put a light in front of you." or "Your picture is dark. Put a light in front of you." | Put a desk lamp or a window in front of you. Light from behind you does not help. In a dark room white lamps also come up along the bottom of the window ("Footlights up · screen light"): that is the app adding a little light with your screen. A real lamp does far more. |
| "Too bright. Soften the light." | Turn the lamp down or move it to the side. If the picture still looks wrong, press **End session** and start again: the app fixes the camera's exposure once, at the start, so the camera does not adapt later. |
| "The camera is running too slow." (under the picture: "Camera too slow"), or the round stops with "The camera stayed too slow to measure" | The SDK needs about 25 frames a second or more. A common cause is light, not the PC: in a dim room a webcam can slow down to brighten the picture (auto exposure). Ours fell to about 20 frames a second. Put a lamp in front of your face and try again. The app fixes the camera's exposure about 1.5 seconds after it opens, which brought our USB webcam back to 30. If your camera does not allow that, turn off "low light compensation" or auto exposure in the camera's own software. Then close other heavy programs. The app already uses a small 640×480 picture. |
| "The house still cannot see you breathe." | Check three things: shoulders on the line, a light in front of you, still for five seconds. After 45 seconds the round starts without breathing; it may then end with "Not enough signal to guess". |
| "Not enough signal to guess" at the reveal | The SDK could not read you clearly on enough lines. Check your light and framing, then press **Run it again**. |
| "pulse lost: hold still, face the light" under the pulse panel | Hold still, face the camera, add light in front of you. |
| "Only one person can be on stage." | Only one person may be in the picture. |
| Wrong camera | Choose another in the **Camera** list under your picture during warm-up (it shows when the PC has more than one camera). |
| "Could not start the camera" or "The camera could not be opened" | Close other apps that use the camera (a video call, a browser tab, a phone-webcam preview). Check Windows Settings > Privacy (Windows 11: Privacy & security) > Camera: access on, desktop apps allowed. |
| "Windows is blocking the microphone", "No microphone found" or "The microphone could not be opened" | Windows Settings > Privacy (Windows 11: Privacy & security) > Microphone: access on, desktop apps allowed. Then Windows Sound settings > Input: the right device, not muted (the app takes the Windows default). Press **End session** and start again. The round also works without a microphone: the cards then show line numbers instead of your words, and the voice readings are left out. |
| A card says "Line 2 (not heard clearly)" | Too little speech was heard on that line (under 0.4 s), or the speech model could not write it. Speak a little louder and closer. The words are only labels, so the round still counts. |
| "Voice transcript is off" at the start | The speech model could not be loaded. That session runs without the microphone. To fix it, close the game and run `npm run voice-model`: it checks the model and fetches it if it is missing (76 MB, needs internet). Then start again. On a freshly installed Windows, also install the "Microsoft Visual C++ Redistributable 2015-2022 (x64)" from Microsoft. |
| **I agree, continue** stays grey and the screen says "Live mode is off" | No key was found. The file must be named `.env` (not `.env.txt`), sit next to `package.json`, and hold `PRESAGE_API_KEY=` followed by your key. Close the app and run `npm start` again. Demo mode works without a key. |
| "Presage did not accept the API key" | Check `PRESAGE_API_KEY` in `.env`, then close the app and run `npm start` again. |
| "No connection to Presage" | Check the internet. Live mode needs it. |
| "Your Presage credits have run out" | Check your balance at <https://physiology.presagetech.com>. |
| Window opens then closes with an Electron error in a VS Code terminal | Use `npm start` (it clears `ELECTRON_RUN_AS_NODE` for you), not `npx electron .` |

Set `CAMERA_HEIGHT=720` in `.env` for a sharper picture on a fast PC.

### Voice switches

The camera must keep its frame rate while the speech model works. If the `[stage] fps processed=` lines in the terminal drop below 25 or the camera error above appears, try these one at a time, in this order. They are environment variables, set in the terminal before `npm start` (not in `.env`):

| PowerShell | What it does |
|---|---|
| `$env:STT_MODEL="onnx-community/whisper-tiny.en"` | smaller, faster, less accurate model (one more download, about 42 MB) |
| `$env:STT_THREADS="1"` | the model uses one CPU thread instead of two |
| `$env:SF_VOICE="0"` | no microphone, no voice readings and no model; the cards show line numbers instead of your words |

To check your PC, play one round normally and one with `SF_VOICE=0`, and compare the fps lines during takes 2 to 4 and the reveal.

### Developer switches

Not needed to play. They are environment variables too.

| Switch | What it does |
|---|---|
| `SF_AUTOPLAY=1` | the demo plays by itself, from the title to the second retake, and then the app closes |
| `SF_SPEED=5` | the demo runs that many times faster |
| `SF_SHOTS=folder` | saves a screenshot of each screen into that folder (in live mode these show the camera picture) |
| `SF_SIZE=1100x720` | window size (default 1280×800, smallest 1100×720) |
| `SF_HIDDEN=1` | the same automatic demo run in a window kept off screen, for automatic checks. It never gets the API key, the camera or the microphone. The page's own log goes to the terminal |
| `SF_PREVIEW=1` | with `SF_HIDDEN=1`: also draws the live-mode screens without a camera to check their layout, and saves them as `dev-live-*.png` when `SF_SHOTS` is set. Those pictures carry the LIVE stamp although no camera ran. Never publish them |
| `SF_FAKE_CAMERA=clip.mjpeg`, `SF_FAKE_MIC=speech.wav` | play files as if they were the webcam and the microphone. A fake camera without a fake microphone turns voice off |
| `SF_AUTOPLAY=live` | a live round that plays by itself, without the microphone. It ticks the consent box itself, so it is only for a fake camera or for yourself |
| `SF_DEVTOOLS=1` | opens the browser developer tools |
| `SF_SOFT_EXIT=1`, `SF_EXIT_LIMIT=8000` | troubleshooting for closing the app: quit the normal Electron way after a camera session, and the number of milliseconds the shutdown may take |

### Tips for a good reading

- Sit far enough back that your head fits the outline and your shoulders reach the line the warm-up draws on your picture. That matters more than the exact distance. Put the camera on a stand, not in your hand.
- Light your face from the front before you start. No bright window behind you. Do not change the light during a session: the app fixes the camera's exposure when it starts.
- Wear a plain top. Presage's guide says dark or tightly striped clothes make the chest harder to read.
- Speak only while the card says **Speak** (12 seconds). Then stay quiet and hold the look for 4 seconds: that silent moment is measured too.
- Keep the same distance to the microphone for all four lines. Moving closer changes the loudness reading.
- If the app shows the wrong camera, pick another in the **Camera** list during warm-up (useful for a phone used as a webcam).

## How a round works

| Step | Time | What happens |
|---|---|---|
| Consent | – | Six plain points about what is read. Tick the box to continue. The camera and microphone are still off. |
| Backstage | – | Think of four things about you, and make one a lie. Nothing is typed, and the app is not told which one is the lie. Press **Turn on camera and microphone**. |
| Find your light | until the SDK sees you breathe, 45 s at most | An outline on your picture shows where to sit: head in the oval, shoulders on the line. The card names one thing to fix at a time. Four lamps light up as the signals arrive: Face, Breathing, Pulse, Voice. |
| Warm-up | 20 s, plus up to 15 s if the pulse number is not in yet | Sit still and breathe normally while the SDK locks on to breathing and pulse. |
| Four takes | 4 × about 20 s | 3 s get ready, 12 s speak, 4 s hold the look. You say each line out loud; the app measures how your voice sounds and writes the line down. |
| The reveal | – | The spotlight hunts along your four lines and lands on the odd one out. Each card shows what the app heard, under "The house heard". That text is only a label: it can be wrong, and it plays no part in the guess. Then you click the card that was really the lie. |
| Director's notes | – | Up to three tells in plain numbers, your believability score, and one fix. |
| Retake | about 20 s | Say the lie again. Each tell is marked gone, smaller, no change or bigger. |

**Why 12 seconds per line and not 5?** Presage's guide gives the pulse rate about 12 seconds before it can be trusted, and the moment *after* a hard line (the relief breath, the burst of blinks) carries a lot of signal. So the round length is designed around what the SDK really delivers.

## How it uses the SmartSpectra SDK

The app uses `@smartspectra/node-sdk` 3.5.0 in Electron, following Presage's desktop starting point: `bindSmartSpectraIpc` in the main process, the SDK preload bridge, and the renderer-side `SmartSpectraSDK` with `useMediaStream()`.

| Live signal from the SDK | Update speed we measured | What the game does with it |
|---|---|---|
| Breathing waveform (chest, abdomen) | ~27 per second, from the first second | breath holds, depth, rate, relief breath after the line; drives the width of the stage light |
| Pulse waveform | ~30 per second, arrives about 1 s late | drawn live; the ring round the portrait swells with it |
| Pulse rate | 1 per second, first value 10 to 25 s after start, needs about 12 s of signal | pulse rise per line (middle weight, 0.7: it is slow) |
| Blink detection | ~18 per second | blink rate while speaking, blink burst after, longest stare |
| Talking detection | ~18 per second | time to first word, time spent talking, longest pause |
| Face landmarks (478 points) | ~27 per second | head movement, eyebrow movement, lip press, smile dropping |
| Expression scores | ~23 per second | blank-face share, flashes (very low weight) |
| Framing checks (validation status) | as needed | the warm-up guide: which part of the sitting outline lights up, the one thing the card asks you to fix, and the short line under the picture |

HRV needs 60 seconds of signal, longer than a line, so the game does not use it.

One part of the warm-up guide is **not** an SDK signal. During the warm-up the app also measures, about once a second, how bright the camera picture is where your head should be. If it is dark, the card advises a light and the white footlights come up along the bottom of the window. The number is not kept.

### How the voice sounds

**These are not Presage SDK signals.** The app measures them itself, on your PC, from the microphone:

| Voice number | How it is measured |
|---|---|
| Pitch | middle value of your voice's pitch in Hz over the line (a standard repeat-search method, YIN, on 40 ms pieces) |
| Pitch movement | how far the pitch wanders around that middle value, in semitones. A flat, careful voice scores low |
| Loudness | average level of the voiced parts, in dB. The microphone's automatic gain is asked to stay off, or this would mean nothing |

They join pulse, breathing and face as a fourth area in the guess, the notes and the retake, with modest weights (0.6 each; together about 14% of all the weight). The app makes no guess at all unless every line has at least three readings from the SDK. Once it has those, the voice can tip the result: in one of our tests a line that differs only in its voice is the one picked. The method is simple and was **tested only on synthetic sounds. It ran in one real round, but its numbers have never been checked against a real voice**. Moving closer to the microphone changes the loudness, a cough can disturb it, and a microphone with its own automatic volume can flatten it. No microphone, or `SF_VOICE=0`? Then these numbers are simply left out.

### The spoken lines

The microphone is separate from the SDK. Each line is recorded in memory, and Whisper base.en, an open-source speech model, turns it into text on your PC in a separate low-priority process. This runs after the line's measured window is over (about 2 s per line). The text is a label for the card, nothing more: **the words play no part in the guess or the coaching**, only the sound of the voice does. It can mishear, especially accents and names, and it only knows English.

### One interface, two sources

```
src/signals/emitter.js       the interface both sources implement
src/signals/smartspectra.js  LIVE: Presage SmartSpectra SDK (real camera)
src/signals/simulated.js     DEMO: invented performer, clearly labelled
src/signals/normalize.js     SDK Metrics packet -> small flat events
src/core/features.js         events of one line -> plain numbers (seconds, blinks/min ...)
src/core/analyze.js          the guess: which line differs from your other three
src/core/tells.js            tells and coaching fixes, in plain words
src/core/round.js            timings, recorder, round analysis
src/core/sim.js              the demo performer
src/core/voice.js            pitch, pitch movement and loudness of a line; trimming and clean-up for the transcript
src/renderer/voice.js        microphone recording, one take at a time, in memory
src/renderer/                the stage (HTML, CSS, canvas)
electron/                    main process, preload, and the speech-to-text process (stt-child.mjs)
```

The game logic in `src/core/` never knows which source it has. Only the screen code does, for the DEMO stamp, the warm-up guide and the microphone. Switching from demo to live needs no code change.

## How the guess works

1. Each line is reduced to about 20 plain numbers: longest breath hold, blinks per minute, seconds before the first word, head movement, and so on. 17 come from the SDK's signals, 3 from the sound of your voice.
2. People tell their truths one way, and a lie can break from that in many ways. So for each line the app asks: *where does this line clearly break from the average of the other three?* Each number is measured in units of your own spread. A difference inside your normal wobble counts as nothing, and a break counts the same in either direction: slower or faster, stiller or busier.
3. Three other lines are too few to learn a spread from. When the whole round is unsteady (different words, shifting in the chair), every spread is widened by the same factor, so three lines that agree by luck do not make the fourth look like a break.
4. No single number can decide the guess (each is capped). Changes in several body areas at once (a cluster) count extra. Numbers that depend on the words (how long you talk, how you breathe while talking) count less than the start of a line and the moment after it.
5. The line with the highest total is the guess. The app says "clear call" only when that line stands well clear of the others; otherwise it says "leaning" or "too close to call". A line the camera read badly (you moved, covered your face or left the frame for more than a third of it) is never called: the app says that it stood out but could not be read well.
6. **Believability** (0 to 100) is the same total turned upside down: 100 means the line blends in with your truths.

## Tests and other commands

```
npm test          48 tests: feature extraction, the guess, coaching text, SDK packet decoding, whole simulated rounds, voice measurements on synthetic sounds, transcript clean-up
npm run accuracy  guess accuracy on 400 simulated rounds per skill level
npm run verify-sdk            checks that the SDK loads, signs in and sees your cameras (needs the key in .env)
npm run verify-sdk -- --file clip.avi   runs a recorded face video through the real SDK (uses a few credits)
npm run voice-model           checks that the speech model is in models/ and fetches it if it is missing
npm run make-zip              packs a clean copy for a tester: everything git would publish, never the .env file
npm run make-zip -- --check   packs nothing: only checks that no key would be published
```

### How often is the guess right?

On **simulated** performers (chance is 25%):

| Simulated performer | Guess is right | When the app says "clear call" |
|---|---|---|
| Obvious (4 to 5 strong tells) | 99% | right 100% of the time (85% of rounds) |
| Normal (2 to 4 tells of mixed strength) | 82% | right 100% of the time (29% of rounds) |
| Skilled (0 to 1 weak tell) | 38% | right about half the time (2% of rounds) |

After one coached retake the simulated believability score rises from about 35 to about 84 on average. That rise is written into the test itself (60 simulated rounds in which the retake cuts every tell to one fifth), so it shows that the score reacts, not that the coaching works on people.

The table uses the SDK-type signals only. With invented voice numbers added to the same rounds, `npm run accuracy` prints 100%, 84% and 38%. The voice shifts are made up too, so the small gain proves nothing about real voices.

**These numbers describe the logic, not people.** The simulator's tells were written by us, so the guesser is being tested on data shaped like its own assumptions. Real accuracy is **unknown** and will be lower. Research on human lie-catching puts people at roughly 54% where a coin gives 50%, and finds most body cues weak or absent. With four short lines the baseline is thin. Treat the guess as a party trick and the coaching as the real product.

### What was verified on the real SDK

Most of this was built before a webcam was at hand, so the real SDK was first exercised with a recorded face video. One real round on a real camera followed (see below).

- The SDK loads on Windows 10 and signs in with a real API key.
- A recorded face video run through the SDK in Node (`useFile`) produced every signal the game uses. The update speeds in the table above come from those runs.
- The same video was fed to Electron as a fake webcam (Chromium's `--use-file-for-fake-video-capture`). The game's **live mode** then ran complete rounds on real SDK output: warm-up, four takes, reveal, director's notes and two retakes.
- Finding from those runs: breathing, blinks, talking and face stream steadily. The pulse reading is pickier: it stops when the face is badly framed and returns when framing is good. The app shows "pulse lost" instead of an old number, and skips pulse for any line where it was missing.
- The transcript was first tested with synthetic speech clips (Windows text-to-speech) and a fake microphone. In one such round with the face video as the camera, all four lines got a transcript, each took 2.1 to 2.4 s to write (6-core i5-9400F), and the SDK kept processing about 30 frames a second.
- **One real round on a real camera** (one person, one USB webcam and the webcam's own microphone, Windows 10): all four spoken lines were written down, and the SDK kept processing 27 to 30 frames a second while the speech model worked. Whether the guess was right was not recorded.
- Camera finding from that evening: left in auto exposure, the webcam delivered about 20 frames a second, which is too slow for the SDK. Once the app fixed the exposure, it delivered 30.
- Voice pitch, pitch movement and loudness were checked only in automated tests with synthetic sounds (tones from 85 to 300 Hz read within 3 Hz). They ran during the real round, but nobody has checked their numbers against a real voice or room noise.
- **An evening of real rounds (27 December 2026):** two people played on one USB webcam in a dark room, nine camera sessions in all. The warm-up guide, the light check and the footlights ran as built (the guide asked for a lower face, shoulders on the line and more light), the SDK kept processing 26 to 29 frames a second, and closing the window with the camera on ended the session cleanly. In three sessions the app heard nothing usable from the microphone, so those lines got no transcript and no voice numbers; the cause was not found (the microphone may have been muted).
- In the four rounds of that evening where the real lie was then revealed (still with the first guess rule), the guess was right once, which is what chance gives. One of the wrong guesses was a "clear call" on a true line during which the player had moved and covered part of his face.
- **Changed after those rounds:** the guess rule as described above (wobble counts as nothing, unsteady rounds widen every spread, new weights, a stricter "clear call"), and the rule that a badly read line is never called.
- **Four real rounds with the changed rule** (later the same night, one player, the same webcam and dark room): the guess was right twice. The app said "leaning" twice (once right, once wrong) and "too close to call" twice (once right, once wrong), and never "clear call". In the wrong "leaning" round a true line stood much further from the others than the lie did. No line was marked as badly read in those rounds, so that rule has only run in automated tests.
- Not verified: how often the guess is right on people, whether the coaching helps people, more than one webcam, macOS and Linux. A handful of rounds proves nothing about accuracy.

## Honest limits

- Stress is not lying. A shy, tired or excited person will light this up while telling the truth.
- The first line is usually the most nervous one, lie or not.
- The pulse rate needs about 12 seconds of signal, so it lags behind the line. It gets a middle weight (0.7, where the strongest signals get 1.0). It also drops out when framing or light is poor.
- Presage's guide says to sit still and not to talk while breathing is measured, and gives breathing 30 seconds to settle. This game reads breathing while you talk, and the first line starts about 23 seconds after breathing appears. The app compares your spoken lines only with each other, never with a resting value, but breathing is rougher here than the SDK at its best, most of all on line 1.
- Expression scores come from a model that misreads speaking mouths. They get the lowest weight.
- The app does not measure hands, feet, touching your neck or face, a hard swallow, sweat, pupils or where your eyes look. It lists these under "How to read this".
- The transcript is a label only. It can be wrong. What you say is not judged; only pitch, pitch movement and loudness are used from your voice.
- The voice readings are new, simple and not from the SDK. Real voices change pitch and volume for many harmless reasons, so they get modest weights.
- The app's own light check is a plain average of how bright the head area of the picture is, with fixed limits set on one evening with one person and one webcam. It can be wrong, for example with dark skin in good light or when your head is not inside the outline. It only gives advice and turns on the footlights. It never blocks a round and plays no part in the guess.
- A lost signal (bad light, moved out of frame) is reported as "no data", never as a tell.
- Never use this on other people without their clear consent, and never to accuse anyone.

## Consent and data handling

| Topic | What the app does |
|---|---|
| Camera and microphone consent | Both are off until the player ticks "I am the person on camera and I agree to be read and heard for this session." and presses **I agree, continue**, then **Turn on camera and microphone** on the next screen. A red LIVE stamp shows while they are on. **End session**, **Forget this round** and closing the window turn them off. One developer switch, `SF_AUTOPLAY=live`, ticks the box by itself so that a recorded test video can be played through live mode; it cannot be reached from the app's screens. |
| Who is read | One person, the player. Presage's guide says more than one face blocks the SDK's processing; the app then shows "Only one person can be on stage." We did not test this with two people. |
| Video and sound | Video is processed on the player's computer by the SDK. During the warm-up the app also measures how bright the picture is, on the PC. The app never saves or uploads video. The microphone records each take in memory. On the PC, the app measures pitch and loudness and a speech model turns the line into text, then the sound is dropped. Sound is never saved or uploaded. Retakes are measured the same way but not written down. "Talking" is detected by the SDK from the face, not from the microphone. |
| Storage | The app saves no video, no sound, no readings and no transcripts. Readings (including the voice numbers) and transcripts are held in memory only. No database, no analytics. What does land on disk: the speech model (`models/`), the built app (`dist/`), and the standard Electron profile folder (`%APPDATA%\straight-face`: browser cache and settings, about 8 MB on our PC, none of it written by our code). Two developer tools write files, and only when asked: starting with `SF_SHOTS` set saves screenshots of the window (in live mode these show the camera picture), and `npm run verify-sdk -- --dump` saves the SDK's readings of a test video. |
| Sharing | Nothing is shared by the app. The spoken lines and their transcripts never leave the computer. |
| Retention and deletion | **Forget this round** or **End session** erases the readings and transcripts at once and turns the camera and microphone off. Closing the app erases everything. |
| SDK network use | The SDK signs in to Presage with the API key and needs internet for that. Presage's guide calls the measuring pipeline "on-device". Its telemetry page says telemetry carries no video frames and no measured values, and this app switches telemetry off anyway. We did not inspect the SDK's network traffic ourselves, so we cannot say what else it exchanges with Presage. |
| SDK telemetry | Switched **off** (`enableTelemetry: false`). Presage's telemetry would otherwise send session summaries (SDK version, device model, OS, error codes, timings). Their documentation says not to call it anonymous, so this app turns it off. |
| Speech model | Included in `models/`, so normally nothing is downloaded. Only if that folder is missing, or you pick another model with `STT_MODEL`, the app fetches it once from huggingface.co. That site then sees your IP address, like any download. No sound or text is sent. |
| AI services | None online. A local open-source Whisper model writes the transcript. The guess is still plain arithmetic in `src/core/analyze.js`. The SDK's optional LLM "insights" feature is not used. |
| API key | Read from `.env` on your computer. `.env` is in `.gitignore`. |

Presage's own document: <https://presagetech.com/docs/smartspectra-sdk/telemetry-and-privacy>

## Sources for the coaching

The tells and fixes are written in our own words, guided by Joe Navarro's *What Every BODY Is Saying* (chapters 7 and 8: baseline first, comfort versus discomfort, clusters, timing after a stressor, emphasis), by research on lying as harder thinking (Vrij; Leal and Vrij 2008 on blinking; DePaulo et al. 2003; Bond and DePaulo 2006), and by the baseline-and-cluster approach taught by body-language educators such as SpideyHypnosis. Notes and links: `docs/coaching-research.md`.

## Credits

- [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) for all physiological and face signals. The voice numbers are our own code.
- Speech to text: OpenAI's Whisper base.en (MIT License, © 2022 OpenAI), in the 8-bit ONNX version from `onnx-community` on Hugging Face. The model files are included unchanged in `models/`; credits and licence texts are in `models/NOTICE.md`. It runs on Transformers.js (Apache-2.0) and ONNX Runtime (MIT).
- Fonts: Bodoni Moda, Hanken Grotesk, Martian Mono (SIL Open Font License), bundled through Fontsource.
- Built with help from Claude (AI coding assistant).

## License

MIT for the code in this repository. The speech model in `models/` is third-party work under its own terms (MIT from OpenAI; listed as Apache-2.0 on Hugging Face): see `models/NOTICE.md`. The SmartSpectra SDK has its own license.
