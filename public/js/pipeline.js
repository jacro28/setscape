// Hevy API JSON -> one row per set, in the browser.
//
// A port of scripts/refresh-data.mjs (the personal app's Node refresh). It produces the same
// row objects the app reads, so app.js can run unchanged on top of it. Differences from the
// Node script are options, not edits:
//   timeZone   the user's own zone (default: the browser's), not Sydney
//   startDate  'YYYY-MM-DD' or null for all history
//   focus      a function (workout, templates) -> { focus, groups, source }; default groupFocus
//              (legacyFocus, the owner's old single-label rules, stays for the parity test)
// Two columns the Node script doesn't have: workout_groups ('Push|Legs') and set_group (per set).
// Weights and distances stay in kg and metres, as the API sends them; units are a display concern.
// Test: product/test/pipeline.test.mjs checks it against the Node script's CSV.

export const MAX_RELIABLE_REPS = 12; // keep in step with scripts/refresh-data.mjs and app.js

// Estimated 1RM, the way Hevy works it out (help.hevyapp.com, "Understanding Your Estimated One-Rep
// Max"): the weight divided by a percentage for the rep count, 50% from 30 reps on. SetScape uses it
// since 19 Dec 2026 (I-64) so its numbers match Hevy's. The personal copy (refresh-data.mjs) stays on
// Epley; the parity test passes epleyE1rm to compare like with like.
const HEVY_PCT = [100, 97, 94, 92, 89, 86, 83, 81, 78, 75, 73, 71, 70, 68, 67, 65, 64, 63, 61, 60,
  59, 58, 57, 56, 55, 54, 53, 52, 51, 50];
export const hevyE1rm = (weight, reps) => weight * 100 / HEVY_PCT[Math.min(reps, 30) - 1];
export const epleyE1rm = (weight, reps) => weight * (1 + reps / 30);
// Brzycki breaks down past 36 reps (divides by zero), so its reps stop at 30, like Hevy's table.
export const brzyckiE1rm = (weight, reps) => weight * 36 / (37 - Math.min(reps, 30));
export const lombardiE1rm = (weight, reps) => weight * reps ** 0.1;

// The formulas a SetScape user can pick in Settings (I-63, 19 Dec 2026). Hevy's table is the default and
// what buildRows writes; app.js works e1rm_kg out again in the browser when another is chosen.
// label: the button; note: the line under the buttons.
export const E1RM_FORMULAS = {
  hevy: { label: 'Hevy', fn: hevyE1rm, note: "Hevy’s own table: the weight divided by a percentage for the reps (75% at 10). Matches the numbers in Hevy." },
  epley: { label: 'Epley', fn: epleyE1rm, note: 'Weight × (1 + reps ÷ 30). The most common formula; about 3–4% above Hevy at 1–8 reps.' },
  brzycki: { label: 'Brzycki', fn: brzyckiE1rm, note: 'Weight × 36 ÷ (37 − reps). Within 1% of Hevy up to 10 reps, a little higher at 11–12.' },
  lombardi: { label: 'Lombardi', fn: lombardiE1rm, note: 'Weight × reps^0.1. Higher than Hevy at 2–6 reps, lower from 8 reps on (about 9% lower at 12).' },
};

// Assisted moves (assisted pull-up, assisted dip): the weight logged is the help, not a load. Hevy
// gives them rep records only, so SetScape does too (I-65): no volume, no est. 1RM, no weight PRs.
export const ASSISTED = 'bodyweight_assisted';

const round = (x, d = 2) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const titleCase = s => (s ? s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Unknown');

export function localClock(timeZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  return iso => {
    const p = {};
    for (const x of fmt.formatToParts(new Date(iso))) p[x.type] = x.value;
    return { date: `${p.year}-${p.month}-${p.day}`, datetime: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}` };
  };
}

// The owner's personal focus rules (spec.md §3): title keyword first, else >= 60% of working
// sets by primary muscle. Kept for the parity test; step 2 of product-plan.md replaces it.
const LEGACY_TITLE = [
  ['Chest & Triceps', /chest|\btris?\b|tricep|\bpush/i],
  ['Back, Shoulders & Biceps', /\bback\b|bicep|\bbis?\b|\bpull/i],
  ['Legs', /\blegs?\b|lower body/i],
];
const LEGACY_MUSCLES = {
  'Legs': ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
  'Chest & Triceps': ['chest', 'triceps'],
  'Back, Shoulders & Biceps': ['lats', 'upper_back', 'biceps'],
};
export function legacyFocus(w, templates) {
  let best = null;
  for (const [name, re] of LEGACY_TITLE) {
    const m = re.exec(w.title || '');
    if (m && (!best || m.index < best.index)) best = { name, index: m.index };
  }
  if (best) return { focus: best.name, source: 'title' };
  const counts = {}; let total = 0;
  for (const e of w.exercises) {
    const pm = templates.get(e.exercise_template_id)?.primary_muscle_group;
    for (const s of e.sets) {
      if (s.type === 'warmup' || !(s.reps > 0)) continue;
      total++;
      for (const [f, list] of Object.entries(LEGACY_MUSCLES)) if (list.includes(pm)) counts[f] = (counts[f] || 0) + 1;
    }
  }
  for (const [f, n] of Object.entries(counts)) if (total && n / total >= 0.6) return { focus: f, source: 'muscles' };
  return { focus: 'Other', source: total ? 'muscles' : 'no weighted sets' };
}

// SetScape focus (17 Dec 2026, product-plan.md): every exercise belongs to one base group, from its
// primary muscle, and a session records every group it trained, not one label, so a day of push and
// legs counts as both. Lateral and front raises are neutral ('Other'): neither a push nor a pull.
export const GROUPS = ['Push', 'Pull', 'Legs', 'Core', 'Cardio'];
const GROUP_OF_MUSCLE = {
  chest: 'Push', triceps: 'Push',
  lats: 'Pull', upper_back: 'Pull', biceps: 'Pull', traps: 'Pull', forearms: 'Pull',
  quadriceps: 'Legs', hamstrings: 'Legs', glutes: 'Legs', calves: 'Legs', abductors: 'Legs', adductors: 'Legs',
  abdominals: 'Core', lower_back: 'Core',
  cardio: 'Cardio',
};
const SHOULDER_PULL = /rear delt|face pull|reverse fly|pull ?apart|upright row|shrug/i;
const SHOULDER_PUSH = /press|push|dip|arnold/i;
const FULL_BODY_LEGS = /deadlift|squat|lunge|swing|thruster|clean|snatch/i;
const FULL_BODY_CARDIO = /burpee|jump|run\b|rowing|bike|rope|sprint|mountain climber|bear crawl|jack/i;
export function exerciseGroup(t) {
  if (!t) return 'Other';
  const m = t.primary_muscle_group, n = t.title || '';
  if (m === 'shoulders') return SHOULDER_PULL.test(n) ? 'Pull' : SHOULDER_PUSH.test(n) ? 'Push' : 'Other';
  if (m === 'full_body') return FULL_BODY_LEGS.test(n) ? 'Legs' : FULL_BODY_CARDIO.test(n) ? 'Cardio' : 'Other';
  return GROUP_OF_MUSCLE[m] || 'Other';
}
// A group counts for a session when it is real work there, not a token accessory:
//   Push / Pull / Legs  >= 3 working sets and >= 30% of the session's push + pull + legs sets
//   Core                >= 3 working sets and >= 15% of all working sets
//   Cardio              >= 20 minutes in total, or >= 15% of all working sets (most logged cardio is a
//                       5–15 minute warm-up, which is not a cardio session)
// Groups are listed in a fixed order (Push, Pull, Legs, Core, Cardio) so a pair always reads the same;
// focus is the lifting group with the most sets. A session with none of them is 'Other'.
export const FOCUS_RULES = { minSets: 3, liftShare: 0.3, addOnShare: 0.15, cardioSecs: 1200 };
export function groupFocus(w, templates) {
  const n = { Push: 0, Pull: 0, Legs: 0, Core: 0, Cardio: 0, Other: 0 };
  let all = 0, cardioSecs = 0;
  for (const e of w.exercises) {
    const g = exerciseGroup(templates.get(e.exercise_template_id));
    for (const s of e.sets) {
      if (s.type === 'warmup') continue;
      n[g]++; all++;
      if (g === 'Cardio') cardioSecs += s.duration_seconds || 0;
    }
  }
  const lift = n.Push + n.Pull + n.Legs, R = FOCUS_RULES, groups = [];
  for (const g of ['Push', 'Pull', 'Legs']) if (n[g] >= R.minSets && n[g] / lift >= R.liftShare) groups.push(g);
  if (n.Core >= R.minSets && n.Core / all >= R.addOnShare) groups.push('Core');
  if (n.Cardio && (cardioSecs >= R.cardioSecs || n.Cardio / all >= R.addOnShare)) groups.push('Cardio');
  const lifts = groups.filter(g => g === 'Push' || g === 'Pull' || g === 'Legs').sort((a, b) => n[b] - n[a]);
  return { focus: lifts[0] || groups[0] || 'Other', groups: groups.length ? groups : ['Other'], source: all ? 'muscles' : 'no working sets' };
}

export function buildRows({ workouts, templates, timeZone, startDate = null, focus = groupFocus, e1rm = hevyE1rm }) {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const toLocal = localClock(tz);
  const inRange = workouts
    .map(w => ({ w, local: toLocal(w.start_time) }))
    .filter(x => !startDate || x.local.date >= startDate)
    .sort((a, b) => a.w.start_time.localeCompare(b.w.start_time));

  const rows = [];
  for (const { w, local } of inRange) {
    const durMin = round((new Date(w.end_time) - new Date(w.start_time)) / 60000, 1);
    const wf = focus(w, templates);
    for (const e of w.exercises) {
      const t = templates.get(e.exercise_template_id);
      for (const s of e.sets) {
        const weight = s.weight_kg ?? null;
        const reps = s.reps ?? null;
        const load = t?.type === ASSISTED ? null : weight;  // assistance is not load
        rows.push({
          workout_id: w.id,
          workout_title: w.title,
          routine_id: w.routine_id ?? '',
          workout_focus: wf.focus,
          workout_focus_source: wf.source,
          workout_groups: (wf.groups || [wf.focus]).join('|'),
          workout_start_local: local.datetime,
          workout_date: local.date,
          workout_duration_min: durMin,
          exercise_order: e.index,
          exercise_name: e.title,
          exercise_template_id: e.exercise_template_id,
          primary_muscle_group: titleCase(t?.primary_muscle_group),
          secondary_muscle_groups: (t?.secondary_muscle_groups || []).map(titleCase).join('|'),
          exercise_type: t?.type ?? '',
          set_group: exerciseGroup(t),
          superset_id: e.superset_id ?? '',
          set_order: s.index,
          set_type: s.type,
          is_working_set: s.type !== 'warmup' ? 1 : 0,
          weight_kg: weight,
          reps,
          duration_s: s.duration_seconds ?? null,
          distance_m: s.distance_meters ?? null,
          volume_kg: load != null && reps != null ? round(load * reps) : null,
          e1rm_kg: load != null && reps > 0 ? round(e1rm(load, reps)) : null,
          is_pr_e1rm: 0,
          is_pr_weight: 0,
        });
      }
    }
  }

  // PRs: working sets in time order per exercise. The first set ever is the baseline; ties
  // don't count; e1RM PRs only from sets of MAX_RELIABLE_REPS or fewer.
  const best = new Map();
  for (const r of rows) {
    if (!r.is_working_set) continue;
    const b = best.get(r.exercise_template_id) ?? { e1rm: null, weight: null };
    // a set at 0 kg carries no load, so it never becomes the baseline (else the first loaded session is a PR; QA, 20 Dec)
    if (r.e1rm_kg > 0 && r.reps <= MAX_RELIABLE_REPS) {
      if (b.e1rm != null && r.e1rm_kg > b.e1rm) r.is_pr_e1rm = 1;
      if (b.e1rm == null || r.e1rm_kg > b.e1rm) b.e1rm = r.e1rm_kg;
    }
    if (r.weight_kg > 0 && r.reps && r.exercise_type !== ASSISTED) {
      if (b.weight != null && r.weight_kg > b.weight) r.is_pr_weight = 1;
      if (b.weight == null || r.weight_kg > b.weight) b.weight = r.weight_kg;
    }
    best.set(r.exercise_template_id, b);
  }

  const now = new Date().toISOString();
  return {
    rows,
    meta: {
      data_as_of_local: toLocal(now).datetime,
      time_zone: tz,
      workouts_in_range: inRange.length,
      first_workout_date: inRange[0]?.local.date ?? null,
      last_workout_date: inRange.at(-1)?.local.date ?? null,
    },
  };
}

// Templates referenced by workouts but missing from the template list (e.g. deleted custom
// exercises). The caller fetches these one by one.
export function missingTemplateIds(workouts, templates) {
  const out = new Set();
  for (const w of workouts) for (const e of w.exercises) if (!templates.has(e.exercise_template_id)) out.add(e.exercise_template_id);
  return [...out];
}
