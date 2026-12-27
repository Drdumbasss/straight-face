// src/core/tells.js
// Turns a measured difference into a plain sentence ("held your breath for 2.1 s") and into
// one thing to try on the next take. The ideas come from Joe Navarro's "What Every BODY Is
// Saying" (ch. 7-8), from research on lying as "harder thinking" (Vrij; Leal & Vrij 2008;
// DePaulo 2003) and from baseline-and-cluster teaching by body-language educators such as
// SpideyHypnosis. All wording is our own. See docs/coaching-research.md for the notes.

const n1 = (x) => x.toFixed(1);
const n0 = (x) => String(Math.round(x));
const pctChange = (v, b) => (b ? Math.round(Math.abs(v - b) / Math.abs(b) * 100) : 0);

/**
 * key -> { up: tell when the value is HIGHER than the player's baseline, down: when LOWER }
 * Each tell: name, what(v,b) sentence, base(b) baseline phrase, why, fixes[], axis label + formatter.
 */
export const TELLS = {
  holdSec: {
    unit: 's', fmt: n1, axis: 'longest breath hold',
    up: {
      name: 'Held breath',
      what: (v) => `You held your breath for ${n1(v)} s.`,
      base: (b) => `Your other takes: ${n1(b)} s.`,
      why: 'Under pressure people clamp down on their breathing. A watcher feels the freeze even if they cannot name it.',
      fixes: [
        'Breathe out fully just before your first word, and start the line on that out-breath.',
        'Take a small sip of air at each comma instead of one big gulp at the start.',
        'Before the cue, do one slow breath: four counts in, six counts out.',
      ],
    },
    down: null,
  },
  breathDepth: {
    unit: '%', fmt: (x) => n0(x * 100), axis: 'breath depth (% of your normal)',
    down: {
      name: 'Shallow breathing',
      what: (v, b) => `Your breathing went ${pctChange(v, b)}% shallower.`,
      base: () => 'In your other takes it stayed full.',
      why: 'Tension lifts the breath high into the chest and makes it small. The voice gets thinner with it.',
      fixes: [
        'Drop your shoulders, then breathe so your belly moves out, not your chest up.',
        'Take two slow belly breaths while the card says "get ready".',
        'Finish one thought per breath so you never run out of air mid-line.',
      ],
    },
    up: {
      name: 'Heavy breathing',
      what: (v, b) => `Your breathing got ${pctChange(v, b)}% deeper than in your other takes.`,
      base: () => 'Your other takes were calmer.',
      why: 'Big visible breaths look like someone bracing for something hard.',
      fixes: [
        'Slow your speaking speed a little. The breath follows the pace.',
        'Plan where you breathe in the sentence, and keep those breaths small.',
        'Let the air out slowly through the nose between phrases.',
      ],
    },
  },
  breathRate: {
    unit: '/min', fmt: n0, axis: 'breaths per minute',
    up: {
      name: 'Faster breathing',
      what: (v) => `You breathed at ${n0(v)} a minute.`,
      base: (b) => `Your other takes: ${n0(b)} a minute.`,
      why: 'Unease speeds the breath up, and fast breath makes speech sound rushed.',
      fixes: [
        'Count four in and six out twice before the take.',
        'Slow the line down by a fifth. Speed is the first thing nerves change.',
        'Pick a steady rhythm and keep it from the first word to the last.',
      ],
    },
    down: {
      name: 'Slowed breathing',
      what: (v) => `Your breathing slowed to ${n0(v)} a minute.`,
      base: (b) => `Your other takes: ${n0(b)} a minute.`,
      why: 'Carefully managed breath looks controlled, and control is what a watcher notices.',
      fixes: [
        'Stop trying to hide the breath. Let it run the way it did in your truths.',
        'Speak at the same pace as your liveliest truth.',
        'Move a little as you talk. A still body slows the breath.',
      ],
    },
  },
  afterSigh: {
    unit: 'x', fmt: n1, axis: 'biggest breath right after (x normal)',
    up: {
      name: 'Relief breath',
      what: (v) => `Right after the line you let out a breath ${n1(v)}x your normal size.`,
      base: (b) => `After your other takes: ${n1(b)}x.`,
      why: 'Stress goes in, relief comes out. A big breath after the last word says "glad that is over".',
      fixes: [
        'Keep breathing at the same size for three seconds after your last word.',
        'Stay in the scene until the timer ends, not until you stop talking.',
        'Let the air out slowly through the nose, never in one puff.',
      ],
    },
    down: null,
  },
  pulse: {
    unit: 'bpm', fmt: n0, axis: 'pulse',
    up: {
      name: 'Pulse rose',
      what: (v, b) => `Your pulse rose by ${n0(v - b)}, to ${n0(v)}.`,
      base: (b) => `Your other takes: about ${n0(b)}.`,
      why: 'Nobody sees a pulse, but it drives what they do see: speed, breath and a tight voice. (This reading is a 12-second average, so it is slow.)',
      fixes: [
        'Say the lie in your head a few times first, so it stops feeling new.',
        'Do one long slow exhale before every statement, the same way each time.',
        'Unclench your hands and toes. Tense limbs push the pulse up.',
      ],
    },
    down: {
      name: 'Pulse dropped',
      what: (v, b) => `Your pulse dropped by ${n0(b - v)}, to ${n0(v)}.`,
      base: (b) => `Your other takes: about ${n0(b)}.`,
      why: 'A drop usually means you went still and careful. Careful reads as guarded.',
      fixes: [
        'Bring the same energy you had in your liveliest truth.',
        'Add one small gesture or nod so the body stays awake.',
        'Tell it as a story you enjoy, not a test you are sitting.',
      ],
    },
  },
  blinkRate: {
    unit: '/min', fmt: n0, axis: 'blinks per minute while speaking',
    down: {
      name: 'Blinking stopped',
      what: (v) => `You blinked ${n0(v)} times a minute while speaking.`,
      base: (b) => `Your other takes: ${n0(b)} a minute.`,
      why: 'Hard thinking cuts blinking. Making a story up is harder than remembering one, so the eyes lock.',
      fixes: [
        'Blink once on purpose at the end of each sentence.',
        'Soften your eyes as if you were telling a friend, not a camera.',
        'Look away for a moment while you think, then come back.',
      ],
    },
    up: {
      name: 'Rapid blinking',
      what: (v) => `You blinked ${n0(v)} times a minute while speaking.`,
      base: (b) => `Your other takes: ${n0(b)} a minute.`,
      why: 'A run of fast blinks shows inner effort. It is one of the easiest nerves to spot on video.',
      fixes: [
        'Pause for half a second before the tricky word.',
        'Slow down on the hard part of the line.',
        'Practise the tricky phrase out loud until it is boring.',
      ],
    },
  },
  blinkAfter: {
    unit: '/min', fmt: n0, axis: 'blinks per minute right after',
    up: {
      name: 'Blink burst after',
      what: (v) => `Right after the line your blinking jumped to ${n0(v)} a minute.`,
      base: (b) => `After your other takes: ${n0(b)} a minute.`,
      why: 'Blinks that were held back rush out once the hard part is over. The "tell" is the moment after, not the line itself.',
      fixes: [
        'Keep your normal blink pace for three seconds after you finish.',
        'End on a calm look and count "one, two, three" before you relax.',
        'Blink naturally during the line so nothing is saved up for the end.',
      ],
    },
    down: null,
  },
  stareSec: {
    unit: 's', fmt: n1, axis: 'longest time without blinking',
    up: {
      name: 'Fixed stare',
      what: (v) => `You went ${n1(v)} s without blinking.`,
      base: (b) => `Your other takes: ${n1(b)} s at most.`,
      why: 'People often hold their eyes wide to look honest. It reads as trying too hard.',
      fixes: [
        'Do not try to prove honesty with your eyes. Let them move and blink.',
        'Glance down or aside once, the way you do when remembering.',
        'Blink on the full stop of each sentence.',
      ],
    },
    down: null,
  },
  startDelay: {
    unit: 's', fmt: n1, axis: 'time before first word',
    up: {
      name: 'Slow start',
      what: (v) => `You took ${n1(v)} s to start speaking.`,
      base: (b) => `Your other takes: ${n1(b)} s.`,
      why: 'Building a story takes a beat. That silent beat before the first word is where a watcher gets suspicious.',
      fixes: [
        'Know your first three words before the cue.',
        'Begin speaking within one second of the cue.',
        'Open all four statements the same way, for example "When I was..."',
      ],
    },
    down: {
      name: 'Jumped the cue',
      what: (v) => `You started after only ${n1(v)} s.`,
      base: (b) => `Your other takes: ${n1(b)} s.`,
      why: 'A rehearsed line shoots out faster than a remembered one. Too ready can look prepared.',
      fixes: [
        'Take one easy breath after the cue, then begin.',
        'Start every statement on the same count: cue, breath, speak.',
        'Let the first word come out slowly.',
      ],
    },
  },
  talkTime: {
    unit: 's', fmt: n1, axis: 'seconds spent talking',
    down: {
      name: 'Short answer',
      what: (v) => `You spoke for only ${n1(v)} s.`,
      base: (b) => `Your other takes: ${n1(b)} s.`,
      why: 'People say less when they are inventing. Fewer details means fewer things to get wrong, and listeners sense the gap.',
      fixes: [
        'Add one small detail to the lie: a place, a colour or a name.',
        'Make every statement about the same length.',
        'Add the same kind of detail to your truths so nothing stands out.',
      ],
    },
    up: {
      name: 'Over-explaining',
      what: (v) => `You spoke for ${n1(v)} s.`,
      base: (b) => `Your other takes: ${n1(b)} s.`,
      why: 'Piling on words to convince is as visible as saying too little.',
      fixes: [
        'Cut the line to one sentence and one detail.',
        'Stop when the point is made. Do not sell it.',
        'Match the length of your shortest truth.',
      ],
    },
  },
  pauseSec: {
    unit: 's', fmt: n1, axis: 'longest pause mid-line',
    up: {
      name: 'Thinking pause',
      what: (v) => `You paused for ${n1(v)} s in the middle of the line.`,
      base: (b) => `Your other takes: ${n1(b)} s.`,
      why: 'A gap in the middle of a sentence is the mind building the next part. Memory rarely needs it.',
      fixes: [
        'Rehearse the lie once out loud so there are no thinking gaps.',
        'If you need a pause, put it at the end of a sentence, never the middle.',
        'Keep the same pace you used in your truths.',
      ],
    },
    down: null,
  },
  // the three voice tells are measured from the microphone in core/voice.js, not by the SDK
  voicePitch: {
    unit: 'Hz', fmt: n0, axis: 'voice pitch',
    up: {
      name: 'Voice went up',
      what: (v, b) => `Your voice sat ${n0(v - b)} Hz higher on this line than on your truths.`,
      base: (b) => `Your other takes: about ${n0(b)} Hz.`,
      why: 'A tight throat lifts the voice. Listeners cannot name the note, but they hear the strain.',
      fixes: [
        'Breathe out before the first word, then speak on what is left.',
        'Hum one low, easy note while the card says "get ready" and start the line there.',
        'Drop your jaw and let your shoulders fall. A loose throat sits lower.',
      ],
    },
    down: {
      name: 'Voice went down',
      what: (v, b) => `Your voice sat ${n0(b - v)} Hz lower on this line than on your truths.`,
      base: (b) => `Your other takes: about ${n0(b)} Hz.`,
      why: 'Pushing the voice down to sound sure of yourself can come across as put on.',
      fixes: [
        'Start on the note you would use to say "guess what happened" to a friend.',
        'Smile slightly on the first word. It lifts the voice back to normal.',
        'Say one of your truths out loud first, then go straight into this line on the same note.',
      ],
    },
  },
  voicePitchVar: {
    unit: 'st', fmt: n1, axis: 'how much your pitch moved (semitones)',
    down: {
      name: 'Flat voice',
      what: (v, b) => `Your pitch moved ${pctChange(v, b)}% less than in your other takes.`,
      base: () => 'In your other takes your voice went up and down more.',
      why: 'A careful speaker irons the tune out of the line. Without it, the words sound read from a card.',
      fixes: [
        'Pick the one word that matters and let your voice rise on it.',
        'Tell it to someone across the table, not to the screen.',
        'Say it once far too dramatically, then do the take at half of that.',
      ],
    },
    up: {
      name: 'Sing-song voice',
      what: (v, b) => `Your pitch moved ${pctChange(v, b)}% more than in your other takes.`,
      base: () => 'Your other takes were more even.',
      why: 'Too much tune sounds like performing. Real memories are usually told quite plainly.',
      fixes: [
        'Read the line once in a bored voice, then keep half of that boredom.',
        'Let your voice fall at the end of the sentence instead of lifting it.',
        'Stress one word only and leave the rest alone.',
      ],
    },
  },
  voiceLoud: {
    unit: 'dB', fmt: n0, axis: 'loudness (nearer to 0 = louder)',
    up: {
      name: 'Got louder',
      what: (v, b) => `You were ${n0(v - b)} dB louder on this line than on your truths.`,
      base: () => 'Your other takes were quieter.',
      why: 'Extra volume sounds like pushing to be believed. (Leaning towards the microphone also raises this number.)',
      fixes: [
        'Say it to someone sitting one metre away, no further.',
        'Let the first word be the quietest one.',
        'Breathe out a little before you start, so there is less air behind the words.',
      ],
    },
    down: {
      name: 'Got quieter',
      what: (v, b) => `You were ${n0(b - v)} dB quieter on this line than on your truths.`,
      base: () => 'Your other takes were louder.',
      why: 'The voice shrinks when we do not want to own the words. (Leaning back from the microphone also lowers this number.)',
      fixes: [
        'Keep the last word as strong as the first. Do not let the line fade out.',
        'Take a full belly breath before the first word so there is air to speak on.',
        'Aim the line at the far wall of the room, without shouting.',
      ],
    },
  },
  headMove: {
    unit: '', fmt: n1, axis: 'head movement',
    down: {
      name: 'Froze',
      what: (v, b) => `Your head moved ${pctChange(v, b)}% less than in your other takes.`,
      base: () => 'In your other takes you moved freely.',
      why: 'When people feel exposed the body locks up. A head that stops moving makes the whole face look guarded.',
      fixes: [
        'Add one small nod on your key word.',
        'Tilt your head a little, the way you do when chatting.',
        'Loosen your neck with a slow side-to-side turn before the take.',
      ],
    },
    up: {
      name: 'Restless head',
      what: (v, b) => `Your head moved ${pctChange(v, b)}% more than in your other takes.`,
      base: () => 'Your other takes were steadier.',
      why: 'Shifting and bobbing lets tension out. Movement that is not in time with the words looks like fidgeting.',
      fixes: [
        'Plant your feet flat and sit tall.',
        'Move your head only on the words that matter.',
        'Slow down. Rushed speech makes the head bob.',
      ],
    },
  },
  browMove: {
    unit: '', fmt: n1, axis: 'eyebrow movement',
    down: {
      name: 'No emphasis',
      what: (v, b) => `Your eyebrows moved ${pctChange(v, b)}% less.`,
      base: () => 'In your other takes they lifted on key words.',
      why: 'When we mean something the brows and head join in on the important word. Without that, the line sounds read out.',
      fixes: [
        'Pick one word to hit and lift your brows on it.',
        'Say the line as if you want the listener to care.',
        'Copy the energy of your liveliest truth.',
      ],
    },
    up: {
      name: 'Busy eyebrows',
      what: (v, b) => `Your eyebrows moved ${pctChange(v, b)}% more.`,
      base: () => 'Your other takes were calmer.',
      why: 'Extra facial effort can look like selling. Emphasis works once, on one word.',
      fixes: [
        'Choose a single word to stress and keep the rest plain.',
        'Relax your forehead before the cue.',
        'Deliver it flatter than feels natural. On camera it will look normal.',
      ],
    },
  },
  smileDrop: {
    unit: '', fmt: n1, axis: 'how fast the smile dropped',
    up: {
      name: 'Smile dropped early',
      what: () => 'Your smile fell away the moment you stopped speaking.',
      base: () => 'In your other takes it faded slowly.',
      why: 'A felt smile lingers after the words. A put-on smile switches off, and viewers catch the switch.',
      fixes: [
        'Let the smile fade after your last word, not on it.',
        'Think of something you truly like so the eyes join the smile.',
        'If a smile does not fit the line, drop it. No smile beats a stuck one.',
      ],
    },
    down: {
      name: 'Held smile',
      what: () => 'You kept smiling after the line, longer than in your other takes.',
      base: () => 'In your other takes your face relaxed.',
      why: 'A smile held too long looks pasted on.',
      fixes: [
        'Let your face rest after the last word.',
        'Smile only if the story is a happy one.',
        'Breathe out after the line. The face relaxes with it.',
      ],
    },
  },
  lipHeight: {
    unit: '', fmt: n1, axis: 'lips visible (lower = pressed)',
    down: {
      name: 'Pressed lips',
      what: () => 'You pressed your lips together after the line.',
      base: () => 'After your other takes your mouth stayed relaxed.',
      why: 'Lips that squeeze thin are a classic discomfort sign, as if holding something in.',
      fixes: [
        'Leave your lips slightly apart whenever you are not speaking.',
        'Rest your tongue behind your lower teeth to loosen the mouth.',
        'Wet your lips before the take, and keep your back teeth apart.',
      ],
    },
    up: null,
  },
  neutral: {
    unit: '%', fmt: n0, axis: 'blank-face score',
    up: {
      name: 'Flat face',
      what: (v) => `Your face read ${n0(v)}% blank.`,
      base: (b) => `Your other takes: ${n0(b)}%.`,
      why: 'People who do not back their own words keep the face under control and show less.',
      fixes: [
        'Feel the story as you tell it. Was it fun, scary, annoying?',
        'Lift your brows once on the most important word.',
        'Match the amount of face movement you had in your truths.',
      ],
    },
    down: null,
  },
  tense: {
    unit: '%', fmt: n0, axis: 'flash of fear or dislike',
    up: {
      name: 'Tense flash',
      what: (v) => `A flash of fear or dislike crossed your face (score ${n0(v)}).`,
      base: (b) => `Your other takes peaked at ${n0(b)}.`,
      why: 'A brief grimace can leak through. Treat this one lightly: expression models misread speaking mouths.',
      fixes: [
        'Decide what feeling fits the story and hold that one feeling.',
        'Tell the lie as a story you enjoy, not a test you fear.',
        'Relax your nose and upper lip before speaking.',
      ],
    },
    down: null,
  },
};

const MIN_Z = 1.2;

/**
 * Build the tells list for one statement from its comparison result.
 * @param {{deviations:Array}} comparison  from analyze.compare()
 * @param {number} max  how many tells to show
 */
export function describeTells(comparison, max = 3) {
  const out = [];
  for (const d of comparison.deviations) {
    if (Math.abs(d.z) < MIN_Z) continue;
    const def = TELLS[d.key];
    const tell = def && (d.z > 0 ? def.up : def.down);
    if (!tell) continue;
    out.push({
      key: d.key, dir: d.z > 0 ? 'up' : 'down', group: d.group, z: d.z, strength: d.strength,
      name: tell.name, what: tell.what(d.value, d.baseline), base: tell.base(d.baseline), why: tell.why,
      fixes: tell.fixes, value: d.value, baseline: d.baseline, refs: d.refs,
      axis: def.axis, unit: def.unit, fmt: def.fmt,
    });
    if (out.length >= max) break;
  }
  return out;
}

/** One fix at a time. `attempt` rotates through the fixes so a retake gets a fresh idea. */
export function pickFix(tells, attempt = 0) {
  if (!tells.length) return null;
  const t = tells[0];
  return { tell: t, fix: t.fixes[attempt % t.fixes.length] };
}

/** Classic tells the camera SDK cannot measure. Shown in the app so nobody thinks it sees everything. */
export const NOT_MEASURED = [
  ['Hands and feet', 'Out of frame. Many coaches rate feet as the most honest part of the body, so this app misses a lot.'],
  ['Touching neck or face', 'Self-soothing touches are not tracked.'],
  ['Your words', 'What you say and which words you pick are not judged. The words are written down only to label the lines.'],
  ['Most of your voice', 'With the microphone on, only pitch, pitch movement and loudness are measured, in a simple way and apart from the SDK. A shaky voice, a cough or an "um" is missed.'],
  ['Hard swallow', 'The throat is below the face points the SDK tracks.'],
  ['Where your eyes look', 'Not measured, and the "looks left = lying" idea failed when tested.'],
  ['Sweat and pupils', 'Not measured.'],
];

/** Rules the coach follows, shown on the "how to read this" panel. */
export const PRINCIPLES = [
  ['Baseline first', 'You are only ever compared with yourself: your other three statements.'],
  ['No single sign means "lie"', 'Every signal here shows effort or tension. Truths can be tense too.'],
  ['Clusters count', 'One odd reading is noise. Several changing together is worth fixing.'],
  ['Timing counts', 'Watch the moment right after the line: the relief breath, the blink burst.'],
];
