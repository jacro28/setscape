// Demo mode: made-up Hevy API data, generated in the browser, so anyone can try SetScape without
// connecting a Hevy account (and before Hevy's 10-account limit is lifted).
//
// demoData({ now, timeZone, persona }) returns { profile, workouts, templates } in exactly the shape
// the Hevy API sends, so the demo runs through the real pipeline (pipeline.js) and app (app/app.js).
// Nothing is fetched from Hevy, nothing is saved and our server is not involved.
//
// Dates follow today. The story is written in weeks before the current week (wa = 0 is this week),
// and sessions sit on fixed weekdays in the user's time zone, so the data always ends this week, the
// week in progress holds only the sessions up to now, and no session ends after `now`. Random choices
// are seeded by persona and week index, not by date, so the story is the same on every visit.
//
// Personas: 'story' is the main demo (a fictional lifter, DEMO_NAME). The others began as edge cases for
// testing (product-plan.md step 2) and are now public sample lifters too (I-40, 18 Dec 2026), each with a
// made-up name, a short label and one line about them: 'new', 'bodyweight', 'cardio' and 'veteran'
// (2,000+ workouts). 'custom' (custom exercises and one deleted template) stays a test-only link.
// Open one with ?demo=<persona>; DEMO_PERSONAS lists the public ones in picker order.
// Exercise IDs and names are Hevy's public exercise library, so the charts read as they would for a
// real account. Tested in product/test/demo.test.mjs.

export const DEMO_NAME = 'Alex';

// ------------------------------------------------------------------ exercise templates
// key: [id, title, type, primary muscle, secondary muscles, equipment, is_custom]
const TPL = {
  bench: ['79D0BB3A', 'Bench Press (Barbell)', 'weight_reps', 'chest', ['triceps', 'shoulders'], 'barbell'],
  ohp: ['7B8D84E8', 'Overhead Press (Barbell)', 'weight_reps', 'shoulders', ['triceps', 'abdominals'], 'barbell'],
  incline: ['07B38369', 'Incline Bench Press (Dumbbell)', 'weight_reps', 'chest', ['triceps', 'shoulders'], 'dumbbell'],
  dip: ['6FCD7755', 'Chest Dip', 'reps_only', 'chest', ['shoulders', 'triceps'], 'machine'],
  adip: ['demo-assisted-dip', 'Chest Dip (Assisted)', 'bodyweight_assisted', 'chest', ['shoulders', 'triceps'], 'machine'],
  pushdown: ['93A552C6', 'Triceps Pushdown', 'weight_reps', 'triceps', [], 'machine'],
  lateral: ['422B08F1', 'Lateral Raise (Dumbbell)', 'weight_reps', 'shoulders', [], 'dumbbell'],
  pullup: ['1B2B1E7C', 'Pull Up', 'reps_only', 'lats', ['upper_back', 'biceps', 'forearms'], 'machine'],
  wpullup: ['729237D1', 'Pull Up (Weighted)', 'bodyweight_weighted', 'lats', ['upper_back', 'biceps', 'forearms'], 'machine'],
  row: ['55E6546F', 'Bent Over Row (Barbell)', 'weight_reps', 'upper_back', ['lats', 'biceps', 'forearms'], 'barbell'],
  pulldown: ['6A6C31A5', 'Lat Pulldown (Cable)', 'weight_reps', 'lats', ['upper_back', 'biceps', 'forearms'], 'machine'],
  cablerow: ['0393F233', 'Seated Cable Row - V Grip (Cable)', 'weight_reps', 'upper_back', ['lats', 'biceps', 'forearms'], 'machine'],
  facepull: ['BE640BA0', 'Face Pull', 'weight_reps', 'shoulders', ['biceps'], 'machine'],
  curl: ['37FCC2BB', 'Bicep Curl (Dumbbell)', 'weight_reps', 'biceps', [], 'dumbbell'],
  squat: ['D04AC939', 'Squat (Barbell)', 'weight_reps', 'quadriceps', ['hamstrings', 'glutes'], 'barbell'],
  deadlift: ['C6272009', 'Deadlift (Barbell)', 'weight_reps', 'glutes', ['hamstrings', 'quadriceps', 'lower_back', 'upper_back', 'lats', 'traps'], 'barbell'],
  rdl: ['2B4B7310', 'Romanian Deadlift (Barbell)', 'weight_reps', 'hamstrings', ['glutes', 'lower_back', 'upper_back', 'lats'], 'barbell'],
  legpress: ['C7973E0E', 'Leg Press (Machine)', 'weight_reps', 'quadriceps', ['glutes', 'hamstrings'], 'machine'],
  legcurl: ['B8127AD1', 'Lying Leg Curl (Machine)', 'weight_reps', 'hamstrings', ['calves'], 'machine'],
  calf: ['E05C2C38', 'Standing Calf Raise (Machine)', 'weight_reps', 'calves', [], 'machine'],
  hipthrust: ['D57C2EC7', 'Hip Thrust (Barbell)', 'weight_reps', 'glutes', ['hamstrings', 'quadriceps', 'adductors'], 'barbell'],
  goblet: ['3D0C7C75', 'Goblet Squat', 'weight_reps', 'quadriceps', ['hamstrings', 'glutes'], 'dumbbell'],
  kbswing: ['F8A0FCCA', 'Kettlebell Swing', 'weight_reps', 'full_body', [], 'kettlebell'],
  plank: ['C6C9B8A0', 'Plank', 'duration', 'abdominals', [], 'none'],
  hlr: ['F8356514', 'Hanging Leg Raise', 'reps_only', 'abdominals', ['forearms'], 'none'],
  situp: ['022DF610', 'Sit Up', 'reps_only', 'abdominals', [], 'none'],
  pushup: ['392887AA', 'Push Up', 'reps_only', 'chest', ['triceps', 'shoulders'], 'none'],
  pike: ['0EFE8162', 'Pike Pushup', 'reps_only', 'shoulders', ['triceps', 'chest'], 'none'],
  invrow: ['425805F4', 'Inverted Row', 'reps_only', 'upper_back', ['lats', 'biceps', 'forearms'], 'machine'],
  lunge: ['5E1A7777', 'Lunge', 'reps_only', 'quadriceps', ['hamstrings', 'glutes'], 'none'],
  jumpsquat: ['70D4EBBF', 'Jump Squat', 'reps_only', 'quadriceps', ['hamstrings', 'glutes', 'calves'], 'none'],
  bridge: ['CDA23948', 'Glute Bridge', 'reps_only', 'glutes', ['hamstrings', 'quadriceps'], 'none'],
  burpee: ['BB792A36', 'Burpee', 'reps_only', 'full_body', [], 'none'],
  treadmill: ['243710DE', 'Treadmill', 'distance_duration', 'cardio', [], 'machine'],
  running: ['AC1BB830', 'Running', 'distance_duration', 'cardio', [], 'none'],
  cycling: ['D8F7F851', 'Cycling', 'distance_duration', 'cardio', [], 'machine'],
  rower: ['0222DB42', 'Rowing Machine', 'distance_duration', 'cardio', [], 'machine'],
  // custom exercises, for the 'custom' persona; 'gone' is a deleted custom exercise: workouts name it
  // but the template list doesn't have it, as happens in Hevy
  sled: ['demo-custom-sled', 'Sled Push', 'weight_reps', 'other', [], 'other', true],
  landmine: ['demo-custom-landmine', 'Landmine Press', 'weight_reps', 'shoulders', ['chest', 'triceps'], 'barbell', true],
  band: ['demo-custom-band', 'Band Pull Apart', 'reps_only', 'shoulders', ['upper_back'], 'other', true],
  gone: ['demo-custom-gone', 'Old Gym Machine', 'weight_reps', 'chest', [], 'machine', true],
};
const DELETED = new Set(['gone']);

// ------------------------------------------------------------------ exercises and how they progress
// kind: load (weight x reps), added (extra weight on a bodyweight move), assist (a bodyweight move with
// help from a machine or band: the weight is the help, falling as the lifter gets stronger), bw (reps only),
// time (duration), cardio (duration and distance).
// from/to: the level at progress 0 and 1 (kg, reps, seconds, or minutes for cardio).
// curve: which progress curve of the persona it follows (else 'generic').
const EX = {
  bench: { tpl: 'bench', kind: 'load', from: 50, to: 95, inc: 2.5, reps: 5, sets: 4, warm: 2, curve: 'bench' },
  ohp: { tpl: 'ohp', kind: 'load', from: 30, to: 55, inc: 2.5, reps: 6, sets: 3, warm: 1 },
  incline: { tpl: 'incline', kind: 'load', from: 18, to: 32, inc: 2, reps: 8, sets: 3 },
  dip: { tpl: 'dip', kind: 'bw', from: 6, to: 14, sets: 3 },
  adip: { tpl: 'adip', kind: 'assist', from: 30, to: 5, inc: 5, repsFrom: 6, repsTo: 10, sets: 3 },
  pushdown: { tpl: 'pushdown', kind: 'load', from: 20, to: 35, inc: 2.5, reps: 10, sets: 3 },
  lateral: { tpl: 'lateral', kind: 'load', from: 6, to: 12, inc: 2, reps: 15, sets: 3 },
  pullup: { tpl: 'pullup', kind: 'bw', from: 4, to: 10, sets: 3 },
  wpullup: { tpl: 'wpullup', kind: 'added', from: 0, to: 17.5, inc: 2.5, reps: 6, sets: 3 },
  row: { tpl: 'row', kind: 'load', from: 40, to: 80, inc: 2.5, reps: 8, sets: 4, warm: 1 },
  pulldown: { tpl: 'pulldown', kind: 'load', from: 40, to: 65, inc: 2.5, reps: 10, sets: 3 },
  cablerow: { tpl: 'cablerow', kind: 'load', from: 40, to: 70, inc: 2.5, reps: 10, sets: 3 },
  facepull: { tpl: 'facepull', kind: 'load', from: 15, to: 27.5, inc: 2.5, reps: 15, sets: 3 },
  curl: { tpl: 'curl', kind: 'load', from: 10, to: 18, inc: 2, reps: 10, sets: 3 },
  squat: { tpl: 'squat', kind: 'load', from: 60, to: 130, inc: 2.5, reps: 5, sets: 4, warm: 2, curve: 'legs' },
  deadlift: { tpl: 'deadlift', kind: 'load', from: 80, to: 165, inc: 2.5, reps: 5, sets: 3, warm: 2, curve: 'legs' },
  rdl: { tpl: 'rdl', kind: 'load', from: 50, to: 100, inc: 2.5, reps: 8, sets: 3, warm: 1, curve: 'legs' },
  legpress: { tpl: 'legpress', kind: 'load', from: 100, to: 200, inc: 5, reps: 10, sets: 3, curve: 'legs' },
  legcurl: { tpl: 'legcurl', kind: 'load', from: 30, to: 50, inc: 2.5, reps: 10, sets: 3, curve: 'legs' },
  calf: { tpl: 'calf', kind: 'load', from: 40, to: 80, inc: 5, reps: 15, sets: 3, curve: 'legs' },
  hipthrust: { tpl: 'hipthrust', kind: 'load', from: 60, to: 140, inc: 5, reps: 8, sets: 3, curve: 'legs' },
  goblet: { tpl: 'goblet', kind: 'load', from: 12, to: 26, inc: 2, reps: 10, sets: 3 },
  kbswing: { tpl: 'kbswing', kind: 'load', from: 12, to: 24, inc: 4, reps: 15, sets: 3 },
  plank: { tpl: 'plank', kind: 'time', from: 40, to: 90, sets: 3 },
  hlr: { tpl: 'hlr', kind: 'bw', from: 8, to: 15, sets: 3 },
  situp: { tpl: 'situp', kind: 'bw', from: 15, to: 30, sets: 3 },
  pushup: { tpl: 'pushup', kind: 'bw', from: 10, to: 30, sets: 3 },
  pike: { tpl: 'pike', kind: 'bw', from: 5, to: 12, sets: 3 },
  invrow: { tpl: 'invrow', kind: 'bw', from: 6, to: 15, sets: 3 },
  lunge: { tpl: 'lunge', kind: 'bw', from: 10, to: 20, sets: 3 },
  jumpsquat: { tpl: 'jumpsquat', kind: 'bw', from: 10, to: 20, sets: 3 },
  bridge: { tpl: 'bridge', kind: 'bw', from: 15, to: 25, sets: 3 },
  burpee: { tpl: 'burpee', kind: 'bw', from: 8, to: 15, sets: 3 },
  // cardio: minutes from/to, speed in metres per second from/to, jitter in minutes
  treadmill: { tpl: 'treadmill', kind: 'cardio', from: 6, to: 8, speed: [2.0, 2.4], jitter: 3, curve: 'flat' }, // a warm-up, not a cardio session
  run: { tpl: 'running', kind: 'cardio', from: 25, to: 32, speed: [2.6, 3.0], jitter: 5 },
  longrun: { tpl: 'running', kind: 'cardio', from: 50, to: 80, speed: [2.6, 3.0], jitter: 8 },
  bike: { tpl: 'cycling', kind: 'cardio', from: 40, to: 60, speed: [6.0, 7.5], jitter: 8 },
  rower: { tpl: 'rower', kind: 'cardio', from: 15, to: 25, speed: [3.5, 4.0], jitter: 4 },
  sled: { tpl: 'sled', kind: 'load', from: 60, to: 120, inc: 10, reps: 1, sets: 4 },
  landmine: { tpl: 'landmine', kind: 'load', from: 20, to: 40, inc: 2.5, reps: 8, sets: 3 },
  band: { tpl: 'band', kind: 'bw', from: 15, to: 25, sets: 3 },
  gone: { tpl: 'gone', kind: 'load', from: 30, to: 50, inc: 5, reps: 10, sets: 3 },
};

// ------------------------------------------------------------------ routines
// (ctx) -> [title, exercise keys]. ctx.n counts earlier sessions of the routine, ctx.wa is weeks ago.
const ROUTINES = {
  push: ({ wa }) => ['Push', ['bench', 'ohp', 'pushdown', 'lateral'].concat(wa <= 30 ? ['dip'] : [])],
  pushB: () => ['Push', ['bench', 'incline', 'dip', 'pushdown', 'lateral']],
  pull: ({ wa }) => ['Pull', [wa <= 30 ? 'wpullup' : 'pullup', 'row', 'pulldown', 'facepull', 'curl']],
  legs: ({ n }) => ['Legs', ['squat', n % 2 ? 'deadlift' : 'rdl', 'legpress', 'legcurl', 'calf']],
  legsB: () => ['Legs', ['deadlift', 'hipthrust', 'legpress', 'calf']],
  upper: () => ['Upper', ['incline', 'cablerow', 'ohp', 'pulldown', 'lateral', 'curl']],
  run: () => ['Sunday run', ['run']],
  // edge-case personas
  bwUpper: () => ['Upper body', ['pushup', 'pullup', 'adip', 'invrow', 'pike']],  // assisted dips: SetScape tracks reps only (I-65)
  bwLower: () => ['Lower body', ['lunge', 'jumpsquat', 'bridge']],
  bwFull: () => ['Full body', ['burpee', 'pushup', 'lunge', 'pullup']],
  easyRun: () => ['Easy run', ['run']],
  longRun: () => ['Long run', ['longrun']],
  bike: () => ['Bike', ['bike']],
  row: () => ['Row', ['rower']],
  strength: () => ['Strength', ['goblet', 'pushup', 'kbswing', 'invrow']],
  customA: () => ['Gym A', ['bench', 'landmine', 'band', 'sled']],
  customB: () => ['Gym B', ['squat', 'gone', 'sled']],
};
const CARDIO_ONLY = new Set(['run', 'easyRun', 'longRun', 'bike', 'row']);

// ------------------------------------------------------------------ personas
// A phase covers weeks ago `from` down to `to`. slots: [weekday (0 = Mon), routine, chance] where the
// routine is a name or 'rota' (the next one in `rota`). miss: chance a planned session is skipped.
// warm: chance of a short treadmill warm-up; core: chance of a plank and leg-raise finisher.
// noUp: no "good day" extra reps (a plateau); deload: half the sets. keep: routines never skipped (I-03:
// the story's leg days land where the tour says they do). A slot function gets (r, counts, weeks ago).
const flat0 = [[1e9, 0], [0, 0]];
const PERSONAS = {
  // The public demo: 60 weeks of a fictional lifter.
  //   59–45 getting started: 3 a week, fast beginner gains and lots of PRs
  //   44–43 two weeks off (a holiday)
  //   42–27 building: 3–4 a week, slower gains, core finishers, Sunday runs
  //   26–15 plateau and drift: bench stalls, legs slip to every third week, missed weeks
  //   14    deload
  //   13–0  back on track: 4 a week, legs back, bench breaks the plateau (PRs in the last weeks)
  story: {
    name: DEMO_NAME, label: 'A year of lifting', about: 'A year of push, pull and legs, with a plateau and a comeback.', weeks: 60, openWeeks: 26,
    // I-13: what to look for, beat by beat, in the 26-week range the demo opens on
    tour: [
      { title: 'A plateau, then a comeback.', text: 'Over these 26 weeks Alex’s bench stalled, legs slipped and a few weeks were missed. A deload week reset things, and the PRs came back. Show me takes you to each part of the story.' },
      { view: 'consistency', find: 'Training days', title: 'Fewer days, then more.', text: 'For the first three months Alex trained Monday, Wednesday and Friday, with a few weeks missed. After the deload: four days a week and Sunday runs, a streak that is still going.' },
      { view: 'strength', set: { exercise: '79D0BB3A', exBw: false, exOpen: true }, find: 'Est. 1RM per session', title: 'The bench plateau.', text: 'Bench Press sits flat for about three months, drops in the deload week, then climbs to new PRs, the diamonds.' },
      { view: 'balance', find: 'Is my training balanced', title: 'Legs slipped, then came back.', text: 'In the weekly grid, the leg rows (hamstrings, quads, glutes, calves) are mostly empty before the deload: legs got one workout every third week. Since the deload they’re filled every week.' },
      { view: 'effort', find: 'Is my weekly load rising', title: 'The deload week.', text: 'About three months back, one short bar sits among full weeks: the deload, with the same workouts but half the sets, and lighter. The lower bars before it are the missed weeks. Since the deload, most weeks sit above the average line.' },
      { view: 'overview', set: { preset: '12w' }, find: '#takeaway', title: 'Just the comeback.', text: 'Now the range is the 12 weeks since the deload. The summary up top tells the comeback: on target every week, and legs back to a third of the sets. Try another sample lifter from the Sample data menu, or connect Hevy to see your own training.' },
    ],
    curves: {
      generic: [[59, 0], [45, 0.42], [43, 0.42], [42, 0.36], [27, 0.72], [15, 0.78], [14, 0.55], [13, 0.76], [0, 1]],
      bench: [[59, 0], [45, 0.47], [42, 0.4], [27, 0.8], [26, 0.82], [15, 0.82], [14, 0.55], [13, 0.8], [6, 0.87], [1, 0.95], [0, 1]],
      legs: [[59, 0], [45, 0.42], [42, 0.36], [27, 0.72], [22, 0.72], [15, 0.64], [14, 0.48], [13, 0.66], [0, 1]],
    },
    phases: [
      { from: 59, to: 45, slots: [[0, 'push'], [2, 'pull'], [4, 'legs']], miss: 0.05, warm: 0.5, core: 0.15 },
      { from: 44, to: 43, off: true },
      { from: 42, to: 27, rota: ['push', 'pull', 'legs'], slots: [[0, 'rota'], [1, 'rota'], [3, 'rota'], [5, 'rota', 0.55], [6, 'run', 0.35]], miss: 0.06, warm: 0.5, core: 0.35 },
      { from: 26, to: 15, slots: [[0, 'push'], [2, 'pull'], [4, (r, c, wa) => (r(), wa % 3 === 0 ? 'legs' : 'upper')]], miss: 0.22, keep: ['legs'], warm: 0.3, core: 0.15, noUp: true },
      { from: 14, to: 14, slots: [[0, 'push'], [2, 'pull'], [4, 'legs']], miss: 0, warm: 0.3, core: 0, deload: true },
      { from: 13, to: 0, slots: [[0, 'pushB'], [1, 'legs'], [3, 'pull'], [5, (r, c) => (c.sat++ % 2 ? 'legsB' : 'upper')], [6, 'run', 0.35]], miss: 0.07, keep: ['legs'], warm: 0.5, core: 0.3 },
    ],
  },
  // A new user: a handful of workouts in the last three weeks.
  new: {
    name: 'Sam', label: 'Just started', about: 'Three weeks in, with only a handful of workouts so far.', weeks: 3, openWeeks: 4, curves: { generic: flat0 },
    tour: [
      { title: 'Just getting started.', text: 'Sam has only a handful of workouts. Here’s what SetScape shows before there’s much history to compare.' },
      { view: 'strength', find: 'Am I getting stronger', title: 'Starting points.', text: 'Each lift has one session, so there’s no trend yet: that first session is its baseline. Log a lift again and it starts to move.' },
      { view: 'consistency', find: 'Weeks on target', title: 'The weekly target.', text: 'A week with 3 or more workouts is on target (Settings changes the number). The week in progress counts once it ends.' },
      { view: 'overview', find: '#takeaway', title: 'That’s Sam.', text: 'Try another sample lifter from the Sample data menu, or connect Hevy to see your own training.' },
    ],
    phases: [{ from: 2, to: 0, slots: [[1, 'push'], [4, 'pull']], miss: 0.15, warm: 0, core: 0 }],
  },
  // Bodyweight only: no load, so no volume, e1RM or weight PRs. Their dips are assisted: the help is
  // logged as weight but isn't load (I-65).
  bodyweight: {
    name: 'Riley', label: 'Calisthenics', about: 'Bodyweight exercises only, no weights.', weeks: 30, openWeeks: 26, curves: { generic: [[29, 0], [0, 1]] },
    tour: [
      { title: 'No weights at all.', text: 'Riley trains with bodyweight only, so there’s no weight to estimate a 1RM from. SetScape tracks reps and hold times instead.' },
      { view: 'strength', find: 'Am I getting stronger', title: 'Reps and holds.', text: 'The ladder ranks each move by its best set: the most reps, or the longest hold. Push-ups more than doubled.' },
      { view: 'effort', find: 'Is my weekly load rising', title: 'Sets, not volume.', text: 'With no added weight there’s no weight × reps to add up, so Effort counts working sets each week.' },
      { view: 'overview', find: '#takeaway', title: 'That’s Riley.', text: 'Try another sample lifter from the Sample data menu, or connect Hevy to see your own training.' },
    ],
    phases: [{ from: 29, to: 0, slots: [[0, 'bwUpper'], [2, 'bwLower'], [4, 'bwFull']], miss: 0.12, warm: 0, core: 0.5 }],
  },
  // Mostly cardio, with one light strength day.
  cardio: {
    name: 'Jordan', label: 'Runs and lifts', about: 'Mostly runs, rides and rows, plus one strength day a week.', weeks: 40, openWeeks: 26, curves: { generic: [[39, 0], [0, 1]] },
    tour: [
      { title: 'Mostly cardio.', text: 'Jordan runs, rides and rows, with one strength day a week. Cardio workouts count toward the weekly target too (Settings can change that).' },
      { view: 'consistency', find: 'Training days', title: 'A weekly rhythm.', text: 'A run most Mondays, a ride on Wednesdays, strength on Thursdays, a long run on Saturdays and a row on some Sundays.' },
      { view: 'balance', find: 'Which focus did I train', title: 'Cardio leads.', text: 'Most of Jordan’s workouts are Cardio. The strength day leans on legs, so Legs take the biggest share of the working sets.' },
      { view: 'overview', find: '#takeaway', title: 'That’s Jordan.', text: 'Try another sample lifter from the Sample data menu, or connect Hevy to see your own training.' },
    ],
    phases: [{ from: 39, to: 0, slots: [[0, 'easyRun'], [2, 'bike'], [3, 'strength', 0.7], [5, 'longRun', 0.85], [6, 'row', 0.4]], miss: 0.1, warm: 0, core: 0.2 }],
  },
  // Eight years at 5 a week: 2,000+ workouts.
  veteran: {
    name: 'Morgan', label: 'Eight years in', about: 'Eight years at five workouts a week: over 2,000 workouts.', weeks: 420, openWeeks: 52, curves: { generic: [[419, 0], [0, 1]] },
    tour: [
      { title: 'Eight years of history.', text: 'Morgan has over 2,000 workouts. The sample opens on the last 52 weeks; the range menu goes back to the start.' },
      { view: 'consistency', find: 'Workouts per week', title: 'Never a missed week.', text: 'Five workouts most weeks, and a streak that runs back to the first week, eight years ago.' },
      { view: 'strength', find: 'Am I getting stronger', title: 'Slow gains.', text: 'After eight years, lifts still creep up, but slowly: the biggest gain this year is about 12%.' },
      { view: 'balance', set: { monthsOpen: true }, find: 'How has my focus shifted', title: 'Month by month.', text: 'Every month since Morgan started has its own small body map. The months in the selected range are highlighted.' },
      { view: 'overview', find: '#takeaway', title: 'That’s Morgan.', text: 'Try another sample lifter from the Sample data menu, or connect Hevy to see your own training.' },
    ],
    phases: [{ from: 419, to: 0, rota: ['push', 'pull', 'legs', 'upper', 'legsB'], slots: [[0, 'rota'], [1, 'rota'], [2, 'rota'], [4, 'rota'], [5, 'rota']], miss: 0.03, warm: 0.3, core: 0.2 }],
  },
  // Custom exercises, one of them deleted.
  custom: {
    name: 'Casey', label: 'Custom exercises', about: 'Their own custom exercises, one of them since deleted.', test: true, weeks: 16, curves: { generic: [[15, 0], [0, 1]] },
    phases: [{ from: 15, to: 0, slots: [[1, 'customA'], [4, 'customB']], miss: 0.1, warm: 0, core: 0.2 }],
  },
};
export const PERSONA_NAMES = Object.keys(PERSONAS);
// The sample lifters offered on the landing page and in the app's "Sample data" menu.
export const DEMO_PERSONAS = PERSONA_NAMES.filter(k => !PERSONAS[k].test)
  .map(k => ({ key: k, name: PERSONAS[k].name, label: PERSONAS[k].label, about: PERSONAS[k].about }));
// The link that opens a sample lifter (the main one, 'story', is plain ?demo).
export const demoHref = key => '?demo' + (key === 'story' ? '' : '=' + key);

// ------------------------------------------------------------------ helpers
// Seeded random numbers (mulberry32), seeded from a string.
function seeded(str) {
  let a = 2166136261;
  for (let i = 0; i < str.length; i++) { a ^= str.charCodeAt(i); a = Math.imul(a, 16777619); }
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Linear interpolation over [[weeksAgo, value], ...], weeks ago descending.
function along(anchors, wa) {
  if (wa >= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    const [a, va] = anchors[i - 1], [b, vb] = anchors[i];
    if (wa >= b) return va + (vb - va) * (a - wa) / (a - b);
  }
  return anchors[anchors.length - 1][1];
}

const roundTo = (x, inc) => Math.round(x / inc) * inc;

// Wall-clock parts of an instant in a time zone.
const fmts = new Map();
function partsIn(tz, ms) {
  let f = fmts.get(tz);
  if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = +x.value;
  return p;
}
// Day number (days since 1970-01-01) of an instant's local date.
function localDay(tz, ms) { const p = partsIn(tz, ms); return Date.UTC(p.year, p.month - 1, p.day) / 864e5; }
// The instant when the local clock in tz shows `minutes` after midnight on local day `day`.
// Two passes settle the offset, including across a daylight-saving change.
export function zonedTime(tz, day, minutes) {
  const want = day * 864e5 + minutes * 60000;
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = partsIn(tz, t);
    t -= Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - want;
  }
  return t;
}

function template(key) {
  const [id, title, type, primary, secondary, equipment, custom] = TPL[key];
  return { id, title, type, primary_muscle_group: primary, secondary_muscle_groups: secondary, equipment, is_custom: !!custom };
}

function makeSets(ex, lvl, r, phase) {
  const out = [];
  const add = (type, weight, reps, dur = null, dist = null) => out.push({
    index: out.length, type, weight_kg: weight, reps, distance_meters: dist, duration_seconds: dur, rpe: null, custom_metric: null,
  });
  const n = phase.deload ? Math.max(1, Math.floor(ex.sets / 2)) : ex.sets;
  const target = ex.kind === 'bw' ? Math.round(ex.from + (ex.to - ex.from) * lvl)
    : ex.kind === 'assist' ? Math.round(ex.repsFrom + (ex.repsTo - ex.repsFrom) * lvl) : ex.reps;
  const reps = i => {
    let k = target;
    if (i === 0 && !phase.noUp && r() < 0.12) k++;  // a good day
    if (i >= 2 && r() < 0.3) k--;                   // tiring
    if (i === n - 1 && r() < 0.04) k -= 2;          // a missed rep or two
    return Math.max(1, k);
  };
  if (ex.kind === 'load' || ex.kind === 'added') {
    const w = Math.max(0, roundTo(ex.from + (ex.to - ex.from) * lvl, ex.inc));
    for (let k = 0; k < (ex.warm || 0); k++) add('warmup', Math.max(ex.inc, roundTo(w * (k ? 0.7 : 0.5), ex.inc)), 5);
    for (let i = 0; i < n; i++) add('normal', w, reps(i));
  } else if (ex.kind === 'assist') {
    const help = Math.max(0, roundTo(ex.from + (ex.to - ex.from) * lvl, ex.inc));
    for (let i = 0; i < n; i++) add('normal', help || null, reps(i));
  } else if (ex.kind === 'bw') {
    for (let i = 0; i < n; i++) add('normal', null, reps(i));
  } else if (ex.kind === 'time') {
    const s = roundTo(ex.from + (ex.to - ex.from) * lvl, 5);
    for (let i = 0; i < n; i++) add('normal', null, null, Math.max(15, s - (i ? roundTo(r() * 15, 5) : 0)));
  } else { // cardio: one set
    const min = Math.max(3, ex.from + (ex.to - ex.from) * lvl + (r() - 0.5) * ex.jitter);
    const speed = ex.speed[0] + (ex.speed[1] - ex.speed[0]) * lvl;
    const dur = Math.round(min * 60);
    add('normal', null, null, dur, Math.round(dur * speed * (0.95 + r() * 0.1)));
  }
  return out;
}

// Minutes a session takes: about 2.5 minutes a working set, 1.5 a warm-up, cardio as logged.
function minutesOf(exercises, r) {
  let m = 4;
  for (const e of exercises) {
    m += 1.5;
    for (const s of e.sets) m += s.duration_seconds && !s.reps ? s.duration_seconds / 60 + 1 : s.type === 'warmup' ? 1.5 : 2.5;
  }
  return m * (0.92 + r() * 0.16);
}

// I-134: real lifters don't log the same order every time. A stable core with the odd swap of neighbours and
// now and then a different opener, more often in older weeks (age 1 = the first week, 0 = this one), so the
// order settles over time. Its own seeded stream, so every other sample number stays as it was.
function varyOrder(keys, r, age) {
  const k = keys.slice();
  if (k.length < 3) return k;
  if (r() < 0.05 + 0.1 * age) [k[0], k[1]] = [k[1], k[0]];
  const swap = 0.08 + 0.2 * age;
  for (let i = 1; i < k.length - 1; i++) if (r() < swap) { [k[i], k[i + 1]] = [k[i + 1], k[i]]; i++; }
  return k;
}

// ------------------------------------------------------------------ the generator
export function demoData({ now = Date.now(), timeZone, persona = 'story' } = {}) {
  const P = PERSONAS[persona] || PERSONAS.story;
  const key = PERSONAS[persona] ? persona : 'story';
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nowMs = +new Date(now);
  const today = localDay(tz, nowMs);
  const monday = today - ((new Date(today * 864e5).getUTCDay() + 6) % 7);

  const used = new Set();
  const workouts = [];
  const counts = { sat: 0 };
  const rotaAt = new Map(); // phase -> next index in its rota

  for (let wa = P.weeks - 1; wa >= 0; wa--) {
    const phase = P.phases.find(p => wa <= p.from && wa >= p.to);
    if (!phase || phase.off) continue;
    const r = seeded(`${key}:${wa}`);
    for (const [weekday, slot, chance = 1] of phase.slots) {
      // Every random choice is drawn whether or not the session happens, so the past never shifts.
      const happens = r() < chance;
      let skipped = r() < phase.miss;
      let name = typeof slot === 'function' ? slot(r, counts, wa) : slot;
      if (skipped && phase.keep && phase.keep.includes(name)) skipped = false;
      if (name === 'rota') {
        const i = rotaAt.get(phase) || 0;
        name = phase.rota[i % phase.rota.length];
        if (happens && !skipped) rotaAt.set(phase, i + 1);
      }
      const warm = r() < phase.warm, core = r() < phase.core;
      // weekdays: mostly before work, about a third after it; weekends mid-morning
      const evening = r() < 0.35;
      const startMin = weekday === 6 ? 7 * 60 + 30 + Math.floor(r() * 60)
        : weekday === 5 ? 9 * 60 + Math.floor(r() * 60)
        : evening ? 17 * 60 + 30 + Math.floor(r() * 60)
        : 6 * 60 + 10 + Math.floor(r() * 40);
      const secs = Math.floor(r() * 60);
      if (!happens || skipped) continue;

      const n = counts[name] = (counts[name] || 0) + 1;
      const [title, base] = ROUTINES[name]({ wa, n: n - 1 });
      const keys = varyOrder(base, seeded(`${key}:${wa}:${weekday}:order`), wa / P.weeks);
      const list = (warm && !CARDIO_ONLY.has(name) ? ['treadmill'] : []).concat(keys, core && !CARDIO_ONLY.has(name) ? ['plank', 'hlr'] : []);
      const exercises = list.map((k, index) => {
        const ex = EX[k];
        const curve = ex.curve === 'flat' ? flat0 : P.curves[ex.curve] || P.curves.generic;
        used.add(ex.tpl);
        return {
          index, title: TPL[ex.tpl][1], notes: null, pinned_notes: [], exercise_template_id: TPL[ex.tpl][0], superset_id: null,
          sets: makeSets(ex, Math.max(0, along(curve, wa)), r, phase),
        };
      });
      const day = monday - wa * 7 + weekday;
      const start = zonedTime(tz, day, startMin) + secs * 1000;
      const end = start + Math.round(minutesOf(exercises, r) * 60000);
      if (end > nowMs) continue; // not yet happened (the rest of this week)
      const iso = new Date(end).toISOString();
      workouts.push({
        id: `demo-${key}-${P.weeks - 1 - wa}-${weekday}`,
        title: phase.deload ? title + ' (deload)' : title,
        routine_id: CARDIO_ONLY.has(name) ? null : `demo-routine-${name}`,
        description: '',
        start_time: new Date(start).toISOString(),
        end_time: iso,
        updated_at: iso,
        created_at: iso,
        media: [],
        exercises,
      });
    }
  }

  const templates = new Map();
  for (const k of used) if (!DELETED.has(k)) { const t = template(k); templates.set(t.id, t); }
  return {
    profile: { username: P.name, weight_unit: 'kg' },
    workouts: workouts.reverse(), // newest first, as the API lists them
    templates,
    name: P.name,
    label: P.label,
    about: P.about,
    persona: key,
    tour: P.tour || null,
    // the range the demo opens on: long enough to show this lifter's story (I-48). Alex at 26 weeks covers the
    // plateau, the deload and the comeback, compared with the building phase before it.
    openWeeks: P.openWeeks || null,
  };
}
