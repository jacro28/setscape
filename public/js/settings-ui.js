// SetScape settings controls, used twice: by the welcome screens shown on a first sign-in (onboarding(),
// below) and by the Settings panel inside the app (app.js gets settingsForm through window.__SETSCAPE__).
// One copy of the controls, so the two can't drift apart. Plain DOM, no innerHTML.
import { PERIODS, MAX_WEEKS, MAX_PER_WEEK, normalise, withTarget, periodDays, fSpan, recentWeeks, suggestion, describe, defaults, GAP_GROUPS, isDate, historyNote, effectiveUnits } from './settings.js';
import { E1RM_FORMULAS } from './pipeline.js';

function el(tag, attrs, kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'cls') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(kids || [])) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

let uid = 0;
// A row of pills (one choice). Updated in place rather than rebuilt, so keyboard focus stays put.
function pillGroup(label, options, pick, isOn, isOff) {
  const id = 'sg' + (++uid);
  const btns = options.map(([value, text, title]) => el('button', { type: 'button', cls: 'pill', text, title, onclick: () => pick(value) }));
  const group = el('div', { cls: 'seg', role: 'group', 'aria-labelledby': id }, btns);
  return {
    label: el('div', { cls: 'set-lbl', id, text: label }),
    group,
    update() {
      options.forEach(([value], i) => {
        btns[i].setAttribute('aria-pressed', String(isOn(value)));
        btns[i].disabled = !!(isOff && isOff(value));
      });
    }
  };
}

// The settings form. sections: any of 'week' (target, stretch, cardio, week start), 'period', 'history'
// (count history from a date; gap warnings), 'strength' (the est. 1RM formula) and 'display' (kg or lb; theme).
// The last three are Settings only.
// ctx: { workouts: [{d, cardioOnly}] | null, today: day number, onChange(settings),
//        history: { days: [day number per workout, every workout], first, last } for the 'history' section }.
// Returns { el, get(), setWorkouts(list) }.
export function settingsForm(initial, sections, ctx) {
  let s = normalise(initial);
  let workouts = ctx.workouts || null;
  let customOpen = !PERIODS.includes(s.weeks);
  const parts = [];
  const set = next => { s = normalise({ ...next, onboarded: s.onboarded }); refresh(); ctx.onChange && ctx.onChange(s); };
  const root = el('div', { cls: 'settings-form' });

  if (sections.includes('week')) {
    const nums = Array.from({ length: MAX_PER_WEEK }, (_, i) => i + 1);
    const target = pillGroup('Weekly target', [[null, 'Off', 'No weekly target: weeks show plain counts']].concat(nums.map(n => [n, String(n)])),
      v => set(withTarget(s, v)), v => s.target === v);
    const stretch = pillGroup('Stretch target (optional)', [[null, 'Off']].concat(nums.slice(1).map(n => [n, String(n)])),
      v => set({ ...s, stretch: v }), v => s.stretch === v, v => s.target === null ? v !== null : v !== null && v <= s.target);
    const hint = el('p', { cls: 'set-hint', 'aria-live': 'polite' });
    const stretchNote = el('p', { cls: 'set-note' });
    const cardioBox = el('input', { type: 'checkbox', id: 'set-cardio' + uid, onchange: e => set({ ...s, cardioCounts: e.target.checked }) });
    const ws = pillGroup('Weeks start on', [['mon', 'Monday'], ['sun', 'Sunday']], v => set({ ...s, weekStart: v }), v => s.weekStart === v);
    root.append(
      el('fieldset', { cls: 'set-block' }, [el('legend', { text: 'Your week' }),
        el('p', { cls: 'set-note', text: 'How many workouts make a good week. Weeks that reach the target show as full teal squares, weeks that miss it as half-height coral ones, and streaks count weeks in a row on target.' }),
        target.label, target.group, hint,
        stretch.label, stretch.group, stretchNote,
        el('label', { cls: 'set-check', for: cardioBox.id }, [cardioBox, el('span', null, [el('b', { text: 'Count cardio-only workouts' }), el('span', { cls: 'set-note', text: 'A workout that was only cardio (a run, a ride) counts toward the target. Turn off if your target is for lifting days.' })])]),
        ws.label, ws.group])
    );
    parts.push(() => {
      target.update(); stretch.update(); ws.update();
      cardioBox.checked = s.cardioCounts;
      stretchNote.textContent = s.target === null ? 'Set a weekly target to add a stretch target.' : 'A bonus goal: weeks that reach it get a ★.';
      const line = workouts ? suggestion(recentWeeks(workouts, ctx.today, s), s.target) : null;
      hint.textContent = line || '';
      hint.hidden = !line;
    });
  }

  if (sections.includes('period')) {
    const period = pillGroup('Compare', PERIODS.map(n => [n, n + ' wks', 'Last ' + n + ' weeks']).concat([['custom', 'Custom']]),
      v => { if (v === 'custom') { customOpen = true; set(s); custom.focus(); } else { customOpen = false; set({ ...s, weeks: v }); } },
      v => v === 'custom' ? customOpen : !customOpen && s.weeks === v);
    const custom = el('input', { type: 'number', min: 1, max: MAX_WEEKS, step: 1, inputmode: 'numeric', cls: 'set-num', 'aria-label': 'Number of weeks, 1 to ' + MAX_WEEKS,
      oninput: e => { const n = Math.round(+e.target.value); if (n >= 1 && n <= MAX_WEEKS) set({ ...s, weeks: n }); } });
    const customRow = el('label', { cls: 'set-custom' }, ['Last ', custom, ' weeks (1–' + MAX_WEEKS + ')']);
    const preview = el('p', { cls: 'set-hint', 'aria-live': 'polite' });
    root.append(el('fieldset', { cls: 'set-block' }, [el('legend', { text: 'Your comparison' }),
      el('p', { cls: 'set-note', text: 'The charts open on your most recent complete weeks and compare them with the same number of weeks before. You can still pick any range while you browse.' }),
      period.label, period.group, customRow, preview]));
    parts.push(() => {
      period.update();
      customRow.hidden = !customOpen;
      if (document.activeElement !== custom) custom.value = String(s.weeks);
      const p = periodDays(s.weeks, ctx.today, s.weekStart);
      preview.textContent = `Last ${s.weeks} week${s.weeks === 1 ? '' : 's'}: ${fSpan(p.start, p.end)}, compared with ${fSpan(p.prevStart, p.prevEnd)}.`;
    });
  }

  if (sections.includes('history')) {
    const hist = ctx.history || { days: [], first: null, last: null };
    const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);
    let dateOpen = s.historyFrom !== null;
    const from = pillGroup('Count history from', [['all', 'All my workouts'], ['date', 'A date']],
      v => { if (v === 'date') { dateOpen = true; set({ ...s, historyFrom: isDate(date.value) ? date.value : s.historyFrom }); date.focus(); } else { dateOpen = false; set({ ...s, historyFrom: null }); } },
      v => v === 'date' ? dateOpen : !dateOpen);
    const date = el('input', { type: 'date', cls: 'set-date', 'aria-label': 'Count history from this date',
      min: hist.first !== null ? iso(hist.first) : null, max: iso(ctx.today),
      onchange: e => { if (isDate(e.target.value)) set({ ...s, historyFrom: e.target.value }); } });
    const dateRow = el('label', { cls: 'set-custom' }, ['From ', date]);
    const note = el('p', { cls: 'set-hint', 'aria-live': 'polite' });
    const boxes = GAP_GROUPS.map(g => {
      const b = el('input', { type: 'checkbox', id: 'set-gap-' + g + (++uid), onchange: e => {
        const on = new Set(s.gapGroups); if (e.target.checked) on.add(g); else on.delete(g);
        set({ ...s, gapGroups: GAP_GROUPS.filter(x => on.has(x)) });
      } });
      return { g, b, row: el('label', { cls: 'set-check set-gap', for: b.id }, [b, el('b', { text: g })]) };
    });
    root.append(el('fieldset', { cls: 'set-block' }, [el('legend', { text: 'Your history' }),
      el('p', { cls: 'set-note', text: 'Starting again after a long break, or have years of old workouts? Pick a date, and All, streaks, bests and PRs count from then.' }),
      from.label, from.group, dateRow, note,
      el('div', { cls: 'set-lbl', id: 'set-gap-lbl', text: 'Gap warnings' }),
      el('p', { cls: 'set-note', text: `The Overview warns when a group has gone 2 weeks without a workout. Untick the groups you don’t train on their own days.` }),
      el('div', { cls: 'set-gaps', role: 'group', 'aria-labelledby': 'set-gap-lbl' }, boxes.map(x => x.row))]));
    parts.push(() => {
      from.update();
      dateRow.hidden = !dateOpen;
      if (s.historyFrom && document.activeElement !== date) date.value = s.historyFrom;
      note.textContent = dateOpen && !s.historyFrom ? 'Pick the first day to count.' : historyNote(dateOpen ? s.historyFrom : null, hist.days);
      boxes.forEach(x => { x.b.checked = s.gapGroups.includes(x.g); });
    });
  }

  if (sections.includes('strength')) {
    const keys = Object.keys(E1RM_FORMULAS);
    const formula = pillGroup('Formula', keys.map(k => [k, E1RM_FORMULAS[k].label + (k === 'hevy' ? ' (default)' : '')]), v => set({ ...s, e1rm: v }), v => s.e1rm === v);
    const note = el('p', { cls: 'set-hint', 'aria-live': 'polite' });
    root.append(el('fieldset', { cls: 'set-block' }, [el('legend', { text: 'Estimated 1RM' }),
      el('p', { cls: 'set-note', text: 'How the most you could lift once is worked out from a set’s weight and reps. Every est. 1RM, change, trend and PR uses it. Only sets of 12 reps or fewer count.' }),
      formula.label, formula.group, note]));
    parts.push(() => { formula.update(); note.textContent = E1RM_FORMULAS[s.e1rm].note; });
  }

  if (sections.includes('display')) {
    // unset units follow the user's Hevy settings (ctx.hevy), so the pill shown lit is the one in use
    const eff = () => effectiveUnits(s, ctx.hevy);
    const units = pillGroup('Weights in', [['kg', 'kg', 'Kilograms'], ['lb', 'lb', 'Pounds']], v => set({ ...s, units: v }), v => eff().units === v);
    const dist = pillGroup('Distances in', [['km', 'km', 'Kilometres'], ['mi', 'mi', 'Miles']], v => set({ ...s, dist: v }), v => eff().dist === v);
    const unitNote = el('p', { cls: 'set-note' }), distNote = el('p', { cls: 'set-note' });
    const fromHevy = (key, what) => ctx.hevy && ctx.hevy[key] ? 'Until you pick one, it matches your Hevy settings' + what + '.' : null;
    const theme = pillGroup('Theme', [['system', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']], v => set({ ...s, theme: v }), v => s.theme === v);
    const grouping = pillGroup('Strength lists', [[true, 'By muscle group'], [false, 'One list']], v => set({ ...s, groupLadders: v }), v => s.groupLadders === v);
    root.append(el('fieldset', { cls: 'set-block' }, [el('legend', { text: 'Display' }),
      units.label, units.group, unitNote,
      dist.label, dist.group, distNote,
      theme.label, theme.group,
      el('p', { cls: 'set-note', text: 'The sun and moon button at the top switches between light and dark too.' }),
      grouping.label, grouping.group,
      el('p', { cls: 'set-note', text: 'How the Strength tab lists your exercises: grouped into push, pull, legs and core, or as one list. Short lists (under 8 exercises, or without two muscle groups of 3 or more) show as one list. The Group by muscle group button on the Strength tab changes this too.' })]));
    parts.push(() => {
      units.update(); dist.update(); theme.update(); grouping.update();
      unitNote.textContent = 'Every weight, est. 1RM and volume. Hevy keeps your workouts as you logged them.' + (s.units ? '' : ' ' + (fromHevy('units', '') || 'Until you pick one, it’s kg.'));
      distNote.textContent = 'Runs, rides and other cardio. ' + (s.dist ? '' : fromHevy('dist', '') || 'Until you pick one, it follows the weights: km with kg, miles with lb.');
    });
  }

  function refresh() { parts.forEach(f => f()); }
  refresh();
  return { el: root, get: () => s, setWorkouts(list) { workouts = list; refresh(); } };
}

// Rows (one per set, from pipeline.js) to one entry per workout, for the target suggestion.
export function workoutsFromRows(rows, dayNum) {
  const by = new Map();
  for (const r of rows) if (!by.has(r.workout_id)) by.set(r.workout_id, { d: dayNum(String(r.workout_date).slice(0, 10)), cardioOnly: r.workout_groups === 'Cardio' });
  return [...by.values()];
}

// ---------------------------------------------------------------- first sign-in: welcome screens
// Shown in the sign-in gate while the first load runs (it can take ~25 s), so setting up costs no time.
// Three steps: welcome → your week → your comparison. "Use defaults" on the first step skips the rest.
// Returns { done: Promise<settings>, setWorkouts(list), ready(), remove() }.
export function onboarding(gate, initial, { name, today, save }) {
  let s = normalise(initial);
  let resolve;
  const done = new Promise(r => { resolve = r; });
  const box = el('section', { id: 'gate-setup', cls: 'setup', 'aria-labelledby': 'setup-h' });
  const loadBox = gate.querySelector('#gate-load');
  gate.classList.add('setup-on');
  gate.insertBefore(box, loadBox);

  let form = null, workouts = null;
  const finish = () => {
    s = normalise({ ...s, onboarded: true });
    save(s);
    remove();
    resolve(s);
  };
  const steps = [
    () => [
      el('p', { cls: 'setup-step', text: 'Welcome' }),
      el('h2', { id: 'setup-h', tabindex: '-1', text: name ? `Welcome to SetScape, ${name}` : 'Welcome to SetScape' }),
      el('p', { text: 'While your workouts load, set three things: your weekly target, which weeks to compare, and when your week starts. It takes about 30 seconds, and you can change any of it later under Settings.' }),
      el('p', { cls: 'set-note', text: 'SetScape only reads from Hevy. Your workouts stay in this browser.' }),
      el('p', { cls: 'actions' }, [
        el('button', { type: 'button', cls: 'primary next', text: 'Set up', onclick: () => go(1) }),
        el('button', { type: 'button', cls: 'outlined', text: 'Use defaults', onclick: finish })]),
      el('p', { cls: 'set-note', text: 'Defaults: ' + describe(defaults()) + '.' })
    ],
    () => {
      form = settingsForm(s, ['week'], { workouts, today, onChange: v => { s = v; } });
      return [el('p', { cls: 'setup-step', text: 'Step 1 of 2' }), el('h2', { id: 'setup-h', tabindex: '-1', text: 'Your week' }), form.el,
        el('p', { cls: 'actions' }, [el('button', { type: 'button', cls: 'primary next', text: 'Next', onclick: () => go(2) }),
          el('button', { type: 'button', cls: 'outlined', text: 'Back', onclick: () => go(0) })])];
    },
    () => {
      form = settingsForm(s, ['period'], { workouts, today, onChange: v => { s = v; } });
      return [el('p', { cls: 'setup-step', text: 'Step 2 of 2' }), el('h2', { id: 'setup-h', tabindex: '-1', text: 'Your comparison' }), form.el,
        el('p', { cls: 'actions' }, [el('button', { type: 'button', cls: 'primary done', text: 'Show my charts', onclick: finish }),
          el('button', { type: 'button', cls: 'outlined', text: 'Back', onclick: () => go(1) })])];
    }
  ];
  function go(n) {
    form = null;
    box.replaceChildren(...steps[n]());
    const hd = box.querySelector('h2');
    if (hd && n) hd.focus();
  }
  function remove() { box.remove(); gate.classList.remove('setup-on'); }
  go(0);
  return {
    done,
    setWorkouts(list) { workouts = list; if (form) form.setWorkouts(list); },
    remove,
  };
}
