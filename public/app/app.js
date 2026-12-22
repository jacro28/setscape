/* SetScape for Hevy: the app. Forked 17 Dec 2026 from the Tableau data app
 * (app/Hevy Training Explorer/.../src/app.js), which stays frozen as the owner's personal tool.
 * Renders every view as hand-built SVG/DOM (no external libraries, no innerHTML with data).
 * Rows come from js/setscape.js, which signs in, builds them in the browser (js/pipeline.js) and
 * sets window.__SETSCAPE_ROWS__ and window.HEVY_META before loading this file. */
(function () {
  'use strict';

  var root = document.getElementById('app');
  var DATASOURCE_NAME = 'Hevy Sets';
  var META = window.HEVY_META || {};
  var NS = 'http://www.w3.org/2000/svg';
  var ROLL = 4;           // rolling window (sessions / workouts), spec §5
  var MAX_RELIABLE_REPS = 12;  // e1RM from sets above this is drawn hollow and kept out of trends
  // The user's settings (js/settings.js), handed over by js/setscape.js: weekly target and optional stretch
  // (null = off), the comparison period the app opens on, the first day of the week and whether cardio-only
  // workouts count toward the target, the date history counts from (historyFrom, null = every workout; see
  // prepRows), which groups get gap warnings (gapGroups), kg or lb (units), the est. 1RM formula (e1rm, see
  // prepRows) and the theme (light, dark or system).
  // applyCfg() sets the values below; Settings calls it again.
  var SS = window.__SETSCAPE__ || null;
  var CFG = SS ? SS.settings : { target: 3, stretch: 4, weeks: 12, weekStart: 'mon', cardioCounts: true, historyFrom: null, gapGroups: ['Push', 'Pull', 'Legs'], units: 'kg', e1rm: 'hevy', theme: 'system', groupLadders: true };
  var TARGET, STRETCH, TGT, THRESH, WS, DAYS, GAP_FOCI;
  // Units: rows are always kg, as Hevy sends them. buildModel multiplies every weight, e1RM and volume by
  // UNIT_K, so the model, the charts' scales and the labels (WU) are all in the user's unit.
  var LB_PER_KG = 2.20462262, UNIT_K, WU, DU;  // DU: 'km' or 'mi' (I-09)
  var DATA_START = META.data_start || '2025-08-01';  // SetScape: the user's first workout
  // Focus groups (17 Dec 2026): a workout records every group it trained (pipeline.js groupFocus), so a
  // day of push and legs counts for both. 'Other' = a workout with none of them. MAIN groups are the ones a
  // gap can be called out for (the user picks which in Settings: GAP_FOCI); core and cardio are add-ons, so a
  // quiet spell there is not a warning.
  var FOCI = ['Push', 'Pull', 'Legs', 'Core', 'Cardio', 'Other'];
  var MAIN_FOCI = ['Push', 'Pull', 'Legs'];
  var MIX = ['Push', 'Pull', 'Legs', 'Core', 'Cardio', 'Other'];  // set groups; 'Other' sets are neutral (raises etc.)
  var LADDER_TOP = 10;    // Strength ladder rows shown before 'Show all'
  var LADDER_DROPS = 3;   // of those, up to this many are the biggest drops, at the bottom (I-58)
  var SEC_CREDIT = 0.5;   // each secondary muscle counts as half a set (spec decisions log)
  // Assisted moves log the help as weight. It isn't load, so (as in Hevy) they get rep records only: no
  // volume or est. 1RM (the pipeline leaves those empty) and no weight PRs; they're tracked by best set (I-65).
  var ASSISTED = 'bodyweight_assisted';
  var VISIBLE_WEEKS = 26;   // the Overview's workouts-per-week card fits this many weeks, then scrolls (owner, 18 Dec)
  var FOCUS_GAP_DAYS = 14;  // a focus with no workout this long before the range ends is called out (Overview takeaway, Effort rows)
  var EFFORT_FLAT_PCT = 2;  // an Effort avg-per-workout change smaller than this is printed grey, not good/bad
  // Time of day, from the local start time (the user's own time zone), on a midnight-to-midnight clock (owner,
  // 19 Dec), so a workout's weekday is always its calendar date. Seven slots: few workouts start before 7 am,
  // so 7 am is a clean edge. "to" is exclusive. short: the label where a column or
  // row is narrow (phones). Late night, Early morning and Night show only for a lifter who trains then.
  var SLOTS = [
    { id: 'late', label: 'Late night', short: 'Late', from: 0, to: 4, range: '12 – 4 am' },
    { id: 'early', label: 'Early morning', short: 'Early', from: 4, to: 7, range: '4 – 7 am' },
    { id: 'morning', label: 'Morning', short: 'Morn', from: 7, to: 11, range: '7 – 11 am' },
    { id: 'lunch', label: 'Lunch', short: 'Lunch', from: 11, to: 14, range: '11 am – 2 pm' },
    { id: 'afternoon', label: 'Afternoon', short: 'Aft', from: 14, to: 17, range: '2 – 5 pm' },
    { id: 'evening', label: 'Evening', short: 'Eve', from: 17, to: 21, range: '5 – 9 pm' },
    { id: 'night', label: 'Night', short: 'Night', from: 21, to: 24, range: '9 pm – 12 am' }
  ];
  function slotOf(hour) {
    for (var i = 0; i < SLOTS.length; i++) if (hour < SLOTS[i].to) return SLOTS[i];
    return SLOTS[SLOTS.length - 1];
  }
  var COLS = ['workout_id', 'workout_title', 'routine_id', 'workout_focus', 'workout_focus_source', 'workout_groups', 'set_group',
    'workout_start_local', 'workout_date',
    'workout_duration_min', 'exercise_order', 'exercise_name', 'exercise_template_id',
    'primary_muscle_group', 'secondary_muscle_groups', 'exercise_type', 'set_order', 'set_type', 'is_working_set', 'weight_kg',
    'reps', 'duration_s', 'volume_kg', 'e1rm_kg', 'is_pr_e1rm', 'is_pr_weight'];

  // ======================================================================== utilities
  function extractData(result) { return result && Array.isArray(result.data) ? result.data : []; }
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function num(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isNaN(n) ? null : n; }

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    setAttrs(e, attrs);
    append(e, kids);
    return e;
  }
  function s(tag, attrs, kids) {
    var e = document.createElementNS(NS, tag);
    setAttrs(e, attrs);
    append(e, kids);
    return e;
  }
  function setAttrs(e, attrs) {
    if (!attrs) return;
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'cls') e.setAttribute('class', v);
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
  }
  function append(e, kids) {
    if (kids === null || kids === undefined || kids === false) return;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (k) {
      if (k === null || k === undefined || k === false) return;
      if (Array.isArray(k)) append(e, k);
      else e.appendChild(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
    });
  }
  // "In the last 3 months, **Back** got…" -> nodes with <b>
  // **bold**, and a newline starts a new line (the Overview takeaway is a few short lines)
  function rich(str) {
    var out = [];
    String(str).split('\n').forEach(function (line, j) {
      // a line starting "!! " is an alert (a training gap): its own block with a coral ● marker, set apart from the rest
      var alert = line.indexOf('!! ') === 0, parts = [];
      if (alert) line = line.slice(3);
      line.split('**').forEach(function (part, i) { parts.push(i % 2 ? h('b', { text: part }) : part); });
      if (alert) { out.push(h('span', { cls: 'tk-alert' }, parts)); return; }
      if (j && !(out.length && out[out.length - 1].className === 'tk-alert')) out.push(h('br'));
      out.push.apply(out, parts);
    });
    return out;
  }

  var nf0 = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('en-AU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function f0(v) { return v === null || v === undefined ? '—' : nf0.format(v); }
  function f1(v) { return v === null || v === undefined ? '—' : nf1.format(v); }
  // I-39: a KPI tile's number, shortened from 100,000 to three significant figures (190,201 → 190k,
  // 1,234,000 → 1.23M) so it fits its tile on a phone. The exact figure is the tooltip. Deltas stay as they are.
  var nf3 = new Intl.NumberFormat('en-AU', { maximumSignificantDigits: 3 });
  function fBig(v) {
    if (v === null || v === undefined || Math.abs(v) < 1e5) return f0(v);
    var k = Number((v / 1e3).toPrecision(3));  // 999,600 rounds to 1000k, so it becomes 1M below
    return Math.abs(k) < 1000 ? nf3.format(k) + 'k' : nf3.format(v / 1e6) + 'M';
  }
  function kpiNum(v) { var t = fBig(v); return t === f0(v) ? t : h('span', { title: f0(v), text: t }); }
  function fKg(v) { return v === null || v === undefined ? '—' : (Math.round(v * 10) % 10 === 0 ? nf0.format(v) : nf1.format(v)); }

  // ---- dates: day numbers (UTC days) from local YYYY-MM-DD strings
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function dn(str) { return Math.round(Date.UTC(+str.slice(0, 4), +str.slice(5, 7) - 1, +str.slice(8, 10)) / 864e5); }
  function ds(n) { var d = new Date(n * 864e5); return d.toISOString().slice(0, 10); }
  function dow(n) { return (new Date(n * 864e5).getUTCDay() + 6) % 7; } // 0 = Mon
  function wdow(n) { return (dow(n) - WS + 7) % 7; }  // position in the user's week: 0 = their first day
  function weekStart(n) { return n - wdow(n); }
  function fDate(n, withYear) { var d = new Date(n * 864e5); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + (withYear === false ? '' : ' ' + d.getUTCFullYear()); }
  function yearOf(n) { return new Date(n * 864e5).getUTCFullYear(); }  // phone filter summary drops the current year to stay on one line
  function fMonthYear(n) { var d = new Date(n * 864e5); return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
  function fDateLong(n) { return DOW[dow(n)] + ' ' + fDate(n); }
  function fTime(str) {
    var hh = +str.slice(11, 13), mm = str.slice(14, 16);
    return (hh % 12 || 12) + ':' + mm + (hh < 12 ? ' am' : ' pm');
  }

  function applyCfg(c) {
    CFG = c;
    TARGET = c.target; STRETCH = c.target === null ? null : c.stretch;
    TGT = TARGET !== null;
    THRESH = TGT ? TARGET : 1;   // with no target, a "good" week is any week with a workout (counts and streaks)
    WS = c.weekStart === 'sun' ? 6 : 0;   // offset from Monday
    DAYS = DOW.slice(WS).concat(DOW.slice(0, WS));
    // units the user hasn't picked follow their Hevy settings (SS.hevyUnits, from /user/info), then kg and km
    var hu = (SS && SS.hevyUnits) || {}, un = c.units || hu.units || 'kg';
    UNIT_K = un === 'lb' ? LB_PER_KG : 1;
    WU = un === 'lb' ? 'lb' : 'kg';
    DU = c.dist || hu.dist || (un === 'lb' ? 'mi' : 'km');  // I-09: then the weights
    GAP_FOCI = MAIN_FOCI.filter(function (f) { return !c.gapGroups || c.gapGroups.indexOf(f) >= 0; });
    buildPresets();
  }
  applyCfg(CFG);

  // ======================================================================== state
  var state = {
    view: 'overview', preset: defaultPreset(), customFrom: null, customTo: null,
    theme: null, focus: 'all', exercise: null, exFocus: null, balanceMetric: 'sets', bodyView: 'level', secondary: true, monthsOpen: false, prOpen: false, bwOpen: false, ladderGroup: CFG.groupLadders !== false, grpClosed: {}, bestsSort: 'newest', bestsAll: false, bestsFind: '', ladderAll: false, ladderNoteOpen: false, strMetric: 'e1rm', ladderSort: 'gain', ladderDir: -1, bwSort: 'gain', bwDir: -1, exOpen: false, exBw: false, loadMetric: 'sets', cardioMetric: 'cmin', musclePin: null, flowWarm: false, flowPick: null, flowGroup: false
  };
  // Theme: the setting (light, dark, or 'system' to follow the device, live). The header button flips to an
  // explicit light or dark and saves that as the setting.
  var DARK_MQ = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function themeFor(c) { return c.theme === 'light' || c.theme === 'dark' ? c.theme : DARK_MQ && DARK_MQ.matches ? 'dark' : 'light'; }
  function applyTheme() {
    var next = themeFor(CFG);
    if (next === state.theme) return false;
    state.theme = next;
    document.documentElement.setAttribute('data-theme', state.theme);
    return true;
  }
  state.theme = themeFor(CFG);
  if (DARK_MQ) {
    var onScheme = function () { if (CFG.theme === 'system' && applyTheme() && M) render(); };
    if (DARK_MQ.addEventListener) DARK_MQ.addEventListener('change', onScheme); else if (DARK_MQ.addListener) DARK_MQ.addListener(onScheme);
  }

  var M = null; // the model
  var RAW = null; // every row, before prepRows
  var HIST_FROM = null; // the history-from date prepRows applied ('YYYY-MM-DD'), or null for every workout

  // Count history from a date (Settings): rows before it are left out, so All, streaks, bests and PRs start
  // there. PR flags are worked out again over what's left, by the rule pipeline.js uses (first set is the
  // baseline, ties don't count, e1RM PRs only from sets of MAX_RELIABLE_REPS or fewer). If no workout is on
  // or after the date, every row is kept (an empty app would help no one) and the Settings note says so.
  // The est. 1RM formula (Settings, I-63): the rows come with Hevy's (pipeline.js). Any other works e1rm_kg out
  // again from each set's weight and reps, where the pipeline gave one (never for assisted moves), and the PRs
  // with it, so every est. 1RM, change, trend and PR uses the one formula.
  function e1rmFn() {
    var F = SS && SS.e1rm;
    return CFG.e1rm && CFG.e1rm !== 'hevy' && F && F[CFG.e1rm] ? F[CFG.e1rm].fn : null;
  }
  function e1rmLabel() { var F = SS && SS.e1rm; return F && F[CFG.e1rm] ? F[CFG.e1rm].label : 'Hevy'; }
  function prepRows(raw) {
    var from = CFG.historyFrom, fn = e1rmFn();
    HIST_FROM = null;
    var kept = raw;
    if (from && from > DATA_START) {
      var inFrom = raw.filter(function (r) { return String(r.workout_date || r.workout_start_local).slice(0, 10) >= from; });
      if (inFrom.length) { kept = inFrom; HIST_FROM = from; }
    }
    if (kept === raw && !fn) return raw;
    kept = kept.map(function (r) {
      var o = {}; for (var k in r) o[k] = r[k]; o.is_pr_e1rm = 0; o.is_pr_weight = 0;
      var kg = num(r.weight_kg), reps = num(r.reps);
      if (fn && num(r.e1rm_kg) !== null && kg !== null && reps > 0) o.e1rm_kg = Math.round(fn(kg, reps) * 100) / 100;
      return o;
    })
      .sort(inWorkoutOrder(kept));
    var best = {};
    kept.forEach(function (r) {
      if (num(r.is_working_set) !== 1) return;
      var b = best[r.exercise_template_id] || (best[r.exercise_template_id] = { e1rm: null, kg: null });
      var e = num(r.e1rm_kg), kg = num(r.weight_kg), reps = num(r.reps);
      // 0 kg is no load: never a baseline (QA, 20 Dec; as in pipeline.js)
      if (e > 0 && reps !== null && reps <= MAX_RELIABLE_REPS) { if (b.e1rm !== null && e > b.e1rm) r.is_pr_e1rm = 1; if (b.e1rm === null || e > b.e1rm) b.e1rm = e; }
      if (kg > 0 && reps && r.exercise_type !== ASSISTED) { if (b.kg !== null && kg > b.kg) r.is_pr_weight = 1; if (b.kg === null || kg > b.kg) b.kg = kg; }
    });
    return kept;
  }

  // ======================================================================== data load
  function loadRows() {
    if (window.__SETSCAPE_ROWS__) return Promise.resolve(window.__SETSCAPE_ROWS__);
    if (window.__HEVY_DEV_ROWS__) return Promise.resolve(window.__HEVY_DEV_ROWS__);
    if (!window.tableau || !tableau.extensions) return Promise.reject(new Error('Extensions API not loaded'));
    var ds;
    return tableau.extensions.initializeAsync().then(function () {
      var wb = tableau.extensions.workbook;
      if (wb && typeof wb.getAllDataSourcesAsync === 'function') return wb.getAllDataSourcesAsync();
      return tableau.extensions.worksheetContent.worksheet.getDataSourcesAsync();
    }).then(function (list) {
      list = list || [];
      ds = list.filter(function (d) { return d && d.name === DATASOURCE_NAME; })[0] || list[0];
      if (!ds) throw new Error('no data source found in the workbook');
      return ds.readMetadataAsync().then(extractData);
    }).then(function (fields) {
      // map our column names to whatever captions Tableau exposes
      var byNorm = {};
      fields.forEach(function (f) { byNorm[norm(f.fieldCaption || f.fieldName)] = f.fieldCaption || f.fieldName; });
      var captions = {};
      var missing = [];
      COLS.forEach(function (c) { if (byNorm[norm(c)]) captions[c] = byNorm[norm(c)]; else missing.push(c); });
      if (missing.length) throw new Error('fields missing from datasource: ' + missing.join(', '));
      // every field as a dimension -> one row per set (workout_id + exercise_order + set_order is unique)
      var query = { fields: COLS.map(function (c) { return { fieldCaption: captions[c] }; }) };
      return ds.queryAsync(query).then(function (res) {
        return extractData(res).map(function (r) {
          var o = {};
          COLS.forEach(function (c) { o[c] = r[captions[c]]; });
          return o;
        });
      });
    });
  }

  // ======================================================================== model
  // Hevy exercise types tracked by reps when logged with no added weight
  var BW_TYPES = ['reps_only', 'bodyweight_weighted', 'bodyweight_assisted'];
  var NOT_A_MUSCLE = ['Other', 'Cardio', 'Full Body', 'Unknown'];
  // the equipment shown under a name; a "(Weighted)" move listed by its sets with no added weight leaves it out,
  // rather than reading "Weighted ... bodyweight" (release QA, 21 Dec)
  function equipOf(ex, bw) { return ex.equip && !(bw && /weighted/i.test(ex.equip)) ? ex.equip : ''; }
  function splitName(title) {
    var m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(title || '');
    return m ? { base: m[1], equip: m[2] } : { base: title, equip: '' };
  }

  // Sets in the order pipeline.js gives the workouts (by UTC start), then exercise and set order. Not by local
  // start time: two workouts saved with the same start time would have their sets mixed together, and in the
  // hour repeated when daylight saving ends a later workout can show an earlier local time (release QA, 21 Dec).
  function inWorkoutOrder(rows) {
    var rank = {};
    rows.forEach(function (r, i) { var id = String(r.workout_id); if (!(id in rank)) rank[id] = i; });
    return function (a, b) {
      return (rank[String(a.workout_id)] - rank[String(b.workout_id)]) || (num(a.exercise_order) - num(b.exercise_order)) || (num(a.set_order) - num(b.set_order));
    };
  }

  // a weight in kg to the user's unit (st.kg holds it from here on, whatever the unit)
  function inUnit(v) { return v === null ? null : v * UNIT_K; }
  function buildModel(raw) {
    var sets = raw.slice().sort(inWorkoutOrder(raw)).map(function (r) {
      var start = String(r.workout_start_local || '').replace('T', ' ');
      var date = String(r.workout_date || start).slice(0, 10);
      return {
        wid: String(r.workout_id), wtitle: r.workout_title || '', routine: r.routine_id || r.workout_title || '',
        focus: FOCI.indexOf(r.workout_focus) >= 0 ? r.workout_focus : 'Other',
        groups: String(r.workout_groups || r.workout_focus || 'Other').split('|').filter(function (g) { return FOCI.indexOf(g) >= 0; }),
        group: MIX.indexOf(r.set_group) >= 0 ? r.set_group : 'Other',
        secondary: r.secondary_muscle_groups ? String(r.secondary_muscle_groups).split('|').filter(Boolean) : [],
        start: start, date: date, d: dn(date), dur: num(r.workout_duration_min),
        exOrder: num(r.exercise_order), exName: r.exercise_name || '', ss: r.superset_id === null || r.superset_id === undefined || r.superset_id === '' ? null : String(r.superset_id), exId: String(r.exercise_template_id),
        muscle: r.primary_muscle_group || 'Unknown', exType: r.exercise_type || '',
        setOrder: num(r.set_order), type: r.set_type || 'normal', working: num(r.is_working_set) === 1,
        kg: inUnit(num(r.weight_kg)), reps: num(r.reps), secs: num(r.duration_s), dist: num(r.distance_m), vol: inUnit(num(r.volume_kg)), e1rm: inUnit(num(r.e1rm_kg)),
        prE: num(r.is_pr_e1rm) === 1, prW: num(r.is_pr_weight) === 1
      };
    });

    var workouts = [], wById = {};
    var exercises = {}, exList = [];
    sets.forEach(function (st) {
      var w = wById[st.wid];
      if (!w) {
        w = wById[st.wid] = { id: st.wid, title: st.wtitle, routine: st.routine, focus: st.focus, groups: st.groups.length ? st.groups : ['Other'], label: (st.groups.length ? st.groups : ['Other']).join(' · '), gSets: {}, gVol: {}, start: st.start, date: st.date, d: st.d,
          dur: st.dur, sets: [], workingSets: 0, volume: 0, cSecs: 0, cDist: 0, cKind: {}, prs: 0, prsW: 0, exSessions: [], prBw: [],
          hour: +st.start.slice(11, 13) + (+st.start.slice(14, 16)) / 60 };
        w.slot = slotOf(w.hour);
        workouts.push(w);
      }
      w.sets.push(st);
      var counted = st.working && st.reps > 0;
      if (counted) { w.workingSets++; w.volume += st.vol || 0; }
      // I-123: cardio time (s) and distance (m) of working cardio sets, for the weekly cardio chart on Effort
      // by activity too (critique, 21 Dec): a km cycled isn't a km run, so the chart stacks them rather than adding them up
      if (st.working && st.group === 'Cardio') {
        w.cSecs += st.secs || 0; w.cDist += st.dist || 0;
        var ck = cardioKind(st.exName), cko = w.cKind[ck] || (w.cKind[ck] = { s: 0, m: 0 });
        cko.s += st.secs || 0; cko.m += st.dist || 0;
      }
      // sets and volume per focus group (cardio sets count by time, as they have no reps)
      if (st.working && (st.reps > 0 || st.secs > 0)) { w.gSets[st.group] = (w.gSets[st.group] || 0) + 1; w.gVol[st.group] = (w.gVol[st.group] || 0) + (st.vol || 0); }

      var ex = exercises[st.exId];
      if (!ex) {
        var sp = splitName(st.exName);
        ex = exercises[st.exId] = { id: st.exId, name: st.exName, base: sp.base, equip: sp.equip, muscle: st.muscle, secondary: st.secondary, sessions: [], bw: [], setCount: 0,
          added: st.exType === 'bodyweight_weighted', bestVol: null, bestVolSet: null, bestVolSe: null };  // weighted bodyweight move: kg is the added load only (I-50)
        exList.push(ex);
      }
      if (counted) ex.setCount++;
      // A set with no added load has no meaningful est. 1RM or top weight, so it stays out of the strength
      // sessions. Bodyweight moves and holds (SetScape, 18 Dec 2026) are tracked instead by their best set:
      // the most reps (push-ups, pull-ups, dips) or, for a timed hold (plank), the longest one. So for them,
      // "getting stronger" means more reps or a longer hold. Cardio is not strength and stays out.
      // Not strength: anything SetScape tags as cardio (burpees, jumping jacks), and timed entries with no
      // muscle of their own (Stretching, Warm Up, Yoga, Pilates) unless named as a hold (Handstand Hold).
      var bwUnit = !st.working || (st.kg > 0 && st.exType !== ASSISTED) || st.group === 'Cardio' ? null
        : st.reps > 0 && BW_TYPES.indexOf(st.exType) >= 0 ? 'reps'
        : st.secs > 0 && st.exType === 'duration' && (NOT_A_MUSCLE.indexOf(st.muscle) < 0 || /hold|lever|handstand/i.test(st.exName)) ? 's' : null;
      if (bwUnit) {
        var bv = bwUnit === 'reps' ? st.reps : st.secs, lb = ex.bw[ex.bw.length - 1];
        if (!lb || lb.wid !== st.wid) { lb = { wid: st.wid, d: st.d, value: null, set: null, unit: bwUnit, nSets: 0, pr: false }; ex.bw.push(lb); }
        lb.nSets++;
        if (lb.value === null || bv > lb.value) { lb.value = bv; lb.set = st; }
      }
      if (st.working && st.e1rm !== null && st.kg > 0) {
        var last = ex.sessions[ex.sessions.length - 1];
        if (!last || last.wid !== st.wid) {
          last = { wid: st.wid, d: st.d, start: st.start, e1rm: null, top: null, best: null, prE: false, prW: false, prV: false, vol: null, volSet: null, nSets: 0,
            reliable: false, hiE1rm: null, hiBest: null };
          ex.sessions.push(last);
        }
        last.nSets++;
        // session e1RM comes from sets of MAX_RELIABLE_REPS or fewer; a session with only
        // high-rep sets keeps its (less reliable) e1RM but is flagged and drawn hollow
        if (st.reps <= MAX_RELIABLE_REPS) {
          if (!last.reliable || st.e1rm > last.e1rm) { last.e1rm = st.e1rm; last.best = st; }
          last.reliable = true;
        } else if (last.hiE1rm === null || st.e1rm > last.hiE1rm) {
          last.hiE1rm = st.e1rm; last.hiBest = st;
          if (!last.reliable) { last.e1rm = st.e1rm; last.best = st; }
        }
        if (last.top === null || st.kg > last.top || (st.kg === last.top && st.reps > last.topSet.reps)) { last.top = st.kg; last.topSet = st; }  // topSet: for the PR history
        if (st.prE) last.prE = true;
        if (st.prW) last.prW = true;
        // Best set volume (weight × reps of one set; I-35), Hevy's own record type. Same PR rules: working sets,
        // the first set is the baseline, ties don't count. No 12-rep cap: volume is measured, not estimated, so
        // high-rep sets (37.5 kg × 15) can set one. Assisted moves have no weight-based records, as in Hevy.
        var sv = st.vol !== null ? st.vol : st.kg * st.reps;
        if (st.exType !== ASSISTED) {
          if (ex.bestVol !== null && sv > ex.bestVol + 1e-9) { st.prV = true; last.prV = true; }
          if (ex.bestVol === null || sv > ex.bestVol + 1e-9) { ex.bestVol = sv; ex.bestVolSet = st; ex.bestVolSe = last; }
        }
        if (last.vol === null || sv > last.vol) { last.vol = sv; last.volSet = st; }
      }
    });
    // session derived: rolling avg, change vs previous, PR counts per workout
    // Rolling average and change use reliable sessions only (an exercise only ever done above
    // 12 reps falls back to all its sessions, flagged highRepOnly).
    exList.forEach(function (ex) {
      ex.highRepOnly = ex.sessions.length > 0 && !ex.sessions.some(function (se) { return se.reliable; });
      if (ex.highRepOnly) ex.sessions.forEach(function (se) { se.reliable = true; });
      var rel = [], prCounted = {};  // workouts where this exercise already counts a PR
      ex.sessions.forEach(function (se) {
        if (se.reliable) {
          var prevRel = rel[rel.length - 1];
          rel.push(se);
          var win = rel.slice(-ROLL);
          se.roll = win.reduce(function (a, q) { return a + q.e1rm; }, 0) / win.length;
          se.change = prevRel ? se.e1rm - prevRel.e1rm : null;
          se.prevRel = prevRel || null;  // the session the change compares with (I-120: not always the one before)
        } else {
          se.roll = rel.length ? rel[rel.length - 1].roll : se.e1rm;  // carried, not drawn
          se.change = null;
        }
        if (isPr(se)) { wById[se.wid].prs++; prCounted[se.wid] = true; }  // one PR per exercise session, whichever records it set (owner, 19 Dec)
        if (se.prW) wById[se.wid].prsW++;
        wById[se.wid].exSessions.push({ ex: ex, se: se });
      });
      // rolling averages for the other Strength measures (I-67): every session counts, as neither is an estimate
      var tops = [], vols = [], avg = function (xs) { return xs.reduce(function (a, v) { return a + v; }, 0) / xs.length; };
      ex.sessions.forEach(function (se) { tops.push(se.top); vols.push(se.vol); se.rollTop = avg(tops.slice(-ROLL)); se.rollVol = avg(vols.slice(-ROLL)); });
      ex.maxTop = ex.sessions.reduce(function (m, se) { return Math.max(m, se.top); }, 0);
      // bodyweight PRs, by the same rule as est. 1RM PRs: the first session is the baseline, ties don't count
      var bestBw = null;
      ex.bw.forEach(function (se) {
        se.pr = bestBw !== null && se.value > bestBw.value;
        if (!bestBw || se.value > bestBw.value) bestBw = se;
        // a "(Weighted)" move done both with and without added weight can beat both bests in one workout:
        // still one PR for that exercise in that workout (release QA, 21 Dec)
        if (se.pr) { if (!prCounted[se.wid]) wById[se.wid].prs++; wById[se.wid].prBw.push(ex); se.set.prB = true; }
      });
      ex.bwBest = bestBw;  // the first session to reach the best value, so its date matches the PR that set it (I-72)
    });
    // effort: change vs previous workout with the same focus ("Other" workouts are not compared)
    // and a rolling volume average over the last ROLL workouts of the same focus (all history, so a range
    // starts with a settled line)
    // A workout with no load (bodyweight only, volume 0) is left out of both: it would read as a collapse in effort.
    // Per group (17 Dec 2026): a Push · Legs day adds its push sets' volume to the Push line and its leg sets'
    // to the Legs line, and is compared with the previous workout of each group on that group's volume.
    var lastByFocus = {}, histByFocus = {};
    workouts.forEach(function (w, i) {
      w.noLoad = !(w.volume > 0);
      w.fx = {};
      w.groups.forEach(function (g) {
        var vol = g === 'Other' ? w.volume : (w.gVol[g] || 0), noLoad = !(vol > 0);
        var p = g === 'Other' || noLoad ? null : lastByFocus[g];
        var hist = histByFocus[g] || (histByFocus[g] = []);
        if (!noLoad) hist.push(vol);
        var vw = hist.slice(-ROLL);
        w.fx[g] = { vol: vol, noLoad: noLoad, change: p ? vol - p.fx[g].vol : null, prev: p || null,
          roll: vw.length ? vw.reduce(function (a, v) { return a + v; }, 0) / vw.length : null };
        if (g !== 'Other' && !noLoad) lastByFocus[g] = w;
      });
      var lo = Math.max(0, i - ROLL + 1), sum = 0, n = 0;
      for (var j = lo; j <= i; j++) if (workouts[j].dur !== null) { sum += workouts[j].dur; n++; }
      w.durRoll = n ? sum / n : null;
    });

    var asOf = META.data_as_of_local || (workouts.length ? workouts[workouts.length - 1].start : ds(Math.floor(Date.now() / 864e5)));
    var mostLogged = exList.filter(function (e) { return e.sessions.length; })
      .sort(function (a, b) { return b.sessions.length - a.sessions.length || b.setCount - a.setCount; })[0];
    return {
      sets: sets, workouts: workouts, wById: wById, exercises: exercises, exList: exList,
      today: dn(asOf.slice(0, 10)), asOf: asOf, dataStart: dn(HIST_FROM || DATA_START), mostLogged: mostLogged ? mostLogged.id : null
    };
  }

  // ======================================================================== ranges
  // Every range is whole weeks, Mon–Sun or Sun–Sat (Settings). The week in progress stays out until its
  // last day has passed, and the first data week is left out too unless logging began on its first day,
  // so a range and its comparison period always hold the same number of complete weeks.
  // Ranges: 4, 8, 12, 16, 26 and 52 weeks, the user's own default when it is another number (Settings), All
  // and Custom dates. Only some get a button of their own (main): 4, 12, 26, 52, the default and All. The rest
  // (8, 16, Custom) sit in a "More" menu at the end of the row, so the row stays short on a phone.
  // (Values live inside the function: applyCfg() runs it before this part of the file has run.)
  var PRESETS;
  function buildPresets() {
    var ns = [4, 8, 12, 16, 26, 52];
    if (ns.indexOf(CFG.weeks) < 0) ns.push(CFG.weeks);
    ns.sort(function (a, b) { return a - b; });
    PRESETS = ns.map(function (n) { return { id: n + 'w', label: n + (n === 1 ? ' wk' : ' wks'), weeks: n }; })
      .concat([{ id: 'all', label: 'All', weeks: null }, { id: 'custom', label: 'Dates', weeks: null }]);
  }
  function defaultPreset() { return CFG.weeks + 'w'; }
  function presetById(id) { return PRESETS.filter(function (x) { return x.id === id; })[0] || null; }
  function lastFullWeekEnd() { return weekStart(M.today) - 1; }
  function firstFullWeekStart() { return weekStart(M.dataStart) === M.dataStart ? M.dataStart : weekStart(M.dataStart) + 7; }
  function fRange(a, b) {
    var ya = new Date(a * 864e5).getUTCFullYear(), yb = new Date(b * 864e5).getUTCFullYear();
    return fDate(a, ya !== yb) + ' – ' + fDate(b);
  }
  function fWeeks(n) { return n + ' week' + (n === 1 ? '' : 's'); }
  function getRange() {
    var p = presetById(state.preset) || presetById(defaultPreset());
    var lastEnd = lastFullWeekEnd(), first = firstFullWeekStart(), start, end = lastEnd;
    if (p.id === 'all') start = first;
    else if (p.id === 'custom') {
      var a = state.customFrom !== null ? state.customFrom : lastEnd - 83, b = state.customTo !== null ? state.customTo : lastEnd;
      if (a > b) { var t = a; a = b; b = t; }
      start = Math.max(first, weekStart(a));       // snap out to whole weeks
      end = Math.min(lastEnd, weekStart(b) + 6);   // never into the week in progress
      if (end < start) start = end - 6;
    } else start = Math.max(first, lastEnd - p.weeks * 7 + 1);
    var len = end - start + 1, weeks = Math.round(len / 7);
    var phrase = p.id === 'all' ? 'Since ' + fDate(start) : p.id === 'custom' ? 'From ' + fDate(start) + ' to ' + fDate(end) : 'In the last ' + fWeeks(weeks);
    // I-34: a range that runs up to now shows the week in progress as an extra "so far" column after it, on the
    // charts with a week axis. It stays outside both periods, so every total and comparison is still like-for-like.
    var live = end === lastEnd;
    return {
      start: start, end: end, len: len, weeks: weeks, prevStart: start - len, prevEnd: start - 1,
      live: live, wipStart: lastEnd + 1, viewEnd: live ? lastEnd + 7 : end,
      hasPrev: start - len >= first,
      phrase: phrase + (state.focus !== 'all' ? ' (' + state.focus + ' workouts only)' : ''),
      label: fRange(start, end), prevLabel: fRange(start - len, start - 1),
      vs: 'vs prior ' + weeks + ' wk' + (weeks === 1 ? '' : 's')
    };
  }
  function inR(d, a, b) { return d >= a && d <= b; }
  function workoutsIn(a, b) { return M.workouts.filter(function (w) { return inR(w.d, a, b) && fw(w); }); }
  // focus filter (header): "all" or one of FOCI
  function hasFocus(w, f) { return w.groups.indexOf(f) >= 0; }
  function fw(w) { return state.focus === 'all' || (!!w && hasFocus(w, state.focus)); }

  function periodStats(a, b) {
    var ws = workoutsIn(a, b), sets = 0, vol = 0, dur = 0, nd = 0, prs = 0;
    ws.forEach(function (w) { sets += w.workingSets; vol += w.volume; prs += w.prs; if (w.dur !== null) { dur += w.dur; nd++; } });
    return { workouts: ws.length, sets: sets, volume: vol, avgDur: nd ? dur / nd : null, prs: prs, list: ws };
  }
  // Per muscle group: primary sets/volume, plus secondary sets/volume (credited at SEC_CREDIT when shown).
  function muscleStats(a, b) {
    var g = {};
    var get = function (n) { return g[n] || (g[n] = { name: n, sets: 0, volume: 0, secSets: 0, secVolume: 0 }); };
    M.sets.forEach(function (st) {
      if (!inR(st.d, a, b) || !st.working || !(st.reps > 0) || !fw(M.wById[st.wid])) return;
      var o = get(st.muscle);
      o.sets++; o.volume += st.vol || 0;
      st.secondary.forEach(function (m) { var q = get(m); q.secSets++; q.secVolume += st.vol || 0; });
    });
    return g;
  }
  // value shown for a group: primary + half-credit secondary when the toggle is on
  function mval(g, metric, part) {
    if (!g) return 0;
    var p = metric === 'sets' ? g.sets : g.volume, s = (metric === 'sets' ? g.secSets : g.secVolume) * SEC_CREDIT;
    if (part === 'primary') return p;
    if (part === 'secondary') return state.secondary ? s : 0;
    return p + (state.secondary ? s : 0);
  }
  function fSets(v) { return Math.abs(v - Math.round(v)) < 0.01 ? f0(v) : f1(v); }
  function focusStats(a, b) {
    var out = {};
    FOCI.forEach(function (f) { out[f] = { name: f, n: 0, sets: 0 }; });
    // a workout counts once for each group it trained
    M.workouts.forEach(function (w) { if (inR(w.d, a, b)) w.groups.forEach(function (g) { out[g].n++; out[g].sets += g === 'Other' ? w.workingSets : (w.gSets[g] || 0); }); });
    return out;
  }
  function lastOfFocus(f) {
    for (var i = M.workouts.length - 1; i >= 0; i--) if (hasFocus(M.workouts[i], f)) return M.workouts[i];
    return null;
  }
  function daysAgo(d) { var n = M.today - d; return n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; }
  // Counts toward the weekly target: every workout, or (Settings) every workout but cardio-only ones.
  function countsT(w) { return CFG.cardioCounts || !(w.groups.length === 1 && w.groups[0] === 'Cardio'); }
  // allFoci: the target's view of a week (every workout, whatever the focus filter). n is then the number
  // that counts toward the target; list keeps every workout, counted ones first.
  function weeksIn(a, b, allFoci) {
    var out = [], byWeek = {};
    M.workouts.forEach(function (w) { if (!allFoci && !fw(w)) return; var k = weekStart(w.d); (byWeek[k] = byWeek[k] || []).push(w); });
    for (var k = weekStart(a); k <= b; k += 7) {
      var list = byWeek[k] || [], n = list.length;
      if (allFoci && !CFG.cardioCounts) {
        var yes = list.filter(countsT);
        n = yes.length;
        list = yes.concat(list.filter(function (w) { return !countsT(w); }));
      }
      out.push({ start: k, n: n, list: list, partial: k + 6 >= M.today });  // in progress until its last day has passed
    }
    return out;
  }
  function weekStatus(n) {
    if (!TGT) return n > 0 ? 'on' : 'missed';
    return STRETCH !== null && n >= STRETCH ? 'stretch' : n >= TARGET ? 'on' : 'missed';
  }
  // The words for a week's status (tooltips); null when there is no target and the week had workouts.
  function statusWord(st, partial, n) {
    if (partial) return 'So far · counts once the week ends';
    if (!TGT) return n ? null : 'No workouts';
    return st === 'missed' ? 'Missed target' : st === 'on' ? 'On target' : 'Stretch goal ★';
  }
  // Labels that change with the target: "3+ workouts" or, with no target, "a workout"
  function tgtRule() { return TGT ? TARGET + '+ workouts' : 'a workout'; }
  function tgtLegend() {
    // the weekly target's colours, for charts that colour weeks by it (all workouts only). I-96: the label says
    // 3+ what, since it also keys charts of sets or volume
    if (state.focus !== 'all') return [{ color: 'var(--good)', label: 'Complete week' }];
    return TGT ? [{ color: 'var(--good)', label: 'On target (' + TARGET + '+ workouts)', tip: 'target' }, { shape: 'missx', color: 'var(--bad)', label: 'Missed (under ' + TARGET + ')', tip: 'missed' }] : [{ color: 'var(--good)', label: 'Complete week' }];
  }
  function streaks() {
    var weeks = weeksIn(M.dataStart, M.today, true), longest = 0, run = 0, best = null;
    weeks.forEach(function (w) {
      if (w.partial) return;
      if (w.n >= THRESH) { run++; if (run > longest) { longest = run; best = w.start; } } else run = 0;
    });
    var cur = run;
    var last = weeks[weeks.length - 1];
    if (last && last.partial && last.n >= THRESH) cur++;  // partial week only adds, never breaks
    if (cur > longest) longest = cur;
    return { current: cur, longest: longest, longestEnd: best };
  }

  // Weeks on target in the range (all workouts, like the weekly bars), and where the misses fall: when every
  // miss (2 or more) is in the later half of the range, an average per week would hide the slide, so say so.
  function targetStats(r) {
    var weeks = weeksIn(r.start, r.end, true).filter(function (k) { return !k.partial; });
    var total = weeks.length, on = weeks.filter(function (k) { return k.n >= THRESH; }).length;
    var perWeek = total ? weeks.reduce(function (a, k) { return a + k.n; }, 0) / total : 0;
    var half = Math.floor(total / 2), missIdx = [];
    weeks.forEach(function (k, i) { if (k.n < THRESH) missIdx.push(i); });
    var late = missIdx.length >= 2 && half >= 2 && missIdx.every(function (i) { return i >= total - half; });
    return { on: on, total: total, misses: missIdx.length, perWeek: perWeek, lateHalf: late ? half : 0 };
  }

  // The two ends a range's "change" compares (owner, 18 Dec 2026): with 4 or more sessions, the best of the first
  // two against the best of the last two, so one light day at either end can't inflate or sink the change; with
  // 2 or 3, the first against the latest. val reads a session's number (est. 1RM, reps or seconds).
  function changeEnds(list, val) {
    var pick = function (xs) { return xs.reduce(function (m, x) { return !m || val(x) > val(m) ? x : m; }, null); };
    return list.length >= 4 ? { early: pick(list.slice(0, 2)), recent: pick(list.slice(-2)) } : { early: list[0], recent: list[list.length - 1] };
  }
  // The Strength tab's measure (I-67, owner 19 Dec): est. 1RM, top weight or best set volume. It switches the
  // ladder's ranking, change, trend and best, and the exercise detail's main chart; the Overview and its takeaway
  // stay on est. 1RM. PRs don't change with it. Per visit only (state.strMetric), not a setting.
  // v: a session's number; roll: its rolling average; rel: whether it counts (only est. 1RM has the rep cap);
  // set: the set it came from; pr: the record of this measure. The charts mark only that record (mark: its shape,
  // prLabel: its legend), so a mark always sits on its own measure's line; PR counts still count every record.
  var METRICS = {
    e1rm: { id: 'e1rm', label: 'Est. 1RM', lower: 'est. 1RM', long: 'estimated 1RM', v: function (q) { return q.e1rm; }, roll: function (q) { return q.roll; },
      rel: function (q) { return q.reliable; }, set: function (q) { return q.best; }, pr: function (q) { return q.prE; }, mark: 'diamond', prLabel: 'Est. 1RM PR' },
    top: { id: 'top', label: 'Top weight', lower: 'top weight', long: 'top weight', v: function (q) { return q.top; }, roll: function (q) { return q.rollTop; },
      rel: function () { return true; }, set: function (q) { return q.topSet; }, pr: function (q) { return q.prW; }, mark: 'diamond', prLabel: 'Weight PR' },
    vol: { id: 'vol', label: 'Best set volume', lower: 'best set volume', long: 'best set volume', v: function (q) { return q.vol; }, roll: function (q) { return q.rollVol; },
      rel: function () { return true; }, set: function (q) { return q.volSet; }, pr: function (q) { return q.prV; }, mark: 'sq', prLabel: 'Set volume PR' }
  };
  function SM() { return METRICS[state.strMetric] || METRICS.e1rm; }
  // One Strength measure for the whole page: the switch above the ladder and the All-time bests Record switch on
  // phones both set it, so they always agree (owner, 20 Dec)
  function setStrMetric(v) { state.strMetric = v; if (v === 'top' && state.ladderSort === 'top') state.ladderSort = 'current'; }
  // exercise numbers for a range, by a measure (default est. 1RM: the Overview)
  function exInRange(ex, r, met) {
    met = met || METRICS.e1rm;
    var se = ex.sessions.filter(function (x) { return inR(x.d, r.start, r.end) && fw(M.wById[x.wid]); });
    if (!se.length) return null;
    var rel = se.filter(met.rel); if (!rel.length) rel = se;
    var lastS = rel[rel.length - 1], ends = changeEnds(rel, met.v), first = ends.early, recent = ends.recent;
    var prs = se.filter(isPr);
    // Last PR and All-time best share one cut-off, the range end (spec 14 Dec; I-54), so a PR this week can't
    // sit beside an older best
    var allPrs = ex.sessions.filter(function (x) { return isPr(x) && x.d <= r.end; });
    var b = bestBy(ex, r.end, met), v = met.v;
    return { ex: ex, se: se, met: met, current: v(lastS), recent: v(recent), change: rel.length > 1 ? v(recent) - v(first) : null,
      pct: rel.length > 1 && v(first) > 0 ? (v(recent) - v(first)) / v(first) * 100 : null,
      prs: prs.length, lastPr: allPrs.length ? allPrs[allPrs.length - 1] : null,
      top: ex.sessions.reduce(function (m, q) { return q.d <= r.end ? Math.max(m, q.top) : m; }, 0),
      best: b, pctBest: b ? v(lastS) / v(b) * 100 : null };
  }
  // ---- thin strength data (SetScape, 18 Dec 2026). A strength comparison needs an exercise with two or more
  // loaded sessions in the range. When the range has none:
  //   - if a longer preset has some, offer it as a one-click button (rangeToCompare);
  //   - if no range has any (a new lifter: every lift logged once), show each lift's baseline instead of a
  //     "change" that can only read "one session" or "no change".
  function openExercise(ex, bw) {
    state.exercise = ex.id; state.exBw = !!bw; state.exOpen = true; state.exFocus = state.focus;
    goView('strength'); scrollToStrengthTop();
  }
  function strengthRows(r) { return M.exList.map(function (ex) { return exInRange(ex, r); }).filter(Boolean); }
  // Bodyweight moves and holds in a range: best set per session (reps, or seconds held), change by changeEnds().
  function fHold(v) { v = Math.round(v); return Math.floor(v / 60) + ':' + ('0' + (v % 60)).slice(-2) + ' min'; }  // 0:30 min next to 1:00 min (I-60)
  function fBw(v, unit) { return unit === 's' ? fHold(v) : f0(v) + ' rep' + (v === 1 ? '' : 's'); }
  function fBwChange(it) { var up = it.change > 0; return (up ? '+' : '−') + f0(Math.abs(it.pct)) + '% (' + (up ? '+' : '−') + fBw(Math.abs(it.change), it.unit) + ')'; }
  function bwInRange(ex, r) {
    var se = ex.bw.filter(function (x) { return inR(x.d, r.start, r.end) && fw(M.wById[x.wid]); });
    if (!se.length) return null;
    var last = se[se.length - 1], best = null, lastPr = null, ends = changeEnds(se, function (x) { return x.value; }), first = ends.early, recent = ends.recent;
    // best = the first session to reach the top value, so its date matches the PR that set it (ties aren't PRs)
    ex.bw.forEach(function (x) { if (x.d <= r.end && (!best || x.value > best.value)) best = x; if (x.pr && x.d <= r.end) lastPr = x; });
    return { ex: ex, se: se, bw: true, unit: last.unit, current: last.value, recent: recent.value, last: last,
      change: se.length > 1 ? recent.value - first.value : null, pct: se.length > 1 && first.value > 0 ? (recent.value - first.value) / first.value * 100 : null,
      prs: se.filter(function (x) { return x.pr; }).length, best: best, lastPr: lastPr };
  }
  function bwRows(r) { return M.exList.map(function (ex) { return ex.bw.length ? bwInRange(ex, r) : null; }).filter(Boolean); }
  function byGain(a, b) { var ca = a.pct === null ? -1e9 : a.pct, cb = b.pct === null ? -1e9 : b.pct; return cb - ca || b.se.length - a.se.length; }
  // ---- ladder sorting (I-36). Each key: menu label, the row's value, and its first direction (-1 = high first).
  // Rows with no value (one session, no PR yet) always go last; ties fall back to the gain order.
  var SORTS = {
    gain: { label: 'Change %', val: function (it) { return it.pct; }, dir: -1, ends: ['Biggest gain first', 'Biggest drop first'] },
    current: { label: 'Est. 1RM', val: function (it) { return it.current; }, dir: -1 },
    pctBest: { label: '% of best', val: function (it) { return !it.best ? null : it.bw ? it.current / it.best.value : it.pctBest; }, dir: -1 },
    name: { label: 'Name', val: function (it) { return it.ex.base.toLowerCase(); }, dir: 1, ends: ['A–Z', 'Z–A'] },
    sessions: { label: 'Sessions', val: function (it) { return it.se.length; }, dir: -1 },
    top: { label: 'Top weight', val: function (it) { return it.top || null; }, dir: -1 },
    best: { label: 'All-time best', val: function (it) { return it.best ? (it.met || METRICS.e1rm).v(it.best) : null; }, dir: -1 },
    prs: { label: 'PRs in range', val: function (it) { return it.prs; }, dir: -1 },
    last: { label: 'Last PR', val: function (it) { return it.lastPr ? it.lastPr.d : null; }, dir: -1, ends: ['Newest first', 'Oldest first'] }
  };
  var SORT_KEYS = { lift: ['gain', 'current', 'pctBest', 'top', 'best', 'prs', 'last', 'sessions', 'name'], bw: ['gain', 'pctBest', 'prs', 'last', 'sessions', 'name'] };
  function sortOf(which) { return which === 'bw' ? { key: state.bwSort, dir: state.bwDir } : { key: state.ladderSort, dir: state.ladderDir }; }
  function setSort(which, key, dir) {
    if (dir === null || dir === undefined) dir = SORTS[key].dir;
    if (which === 'bw') { state.bwSort = key; state.bwDir = dir; } else { state.ladderSort = key; state.ladderDir = dir; }
    render();
  }
  function sortRows(rows, which) {
    var st = sortOf(which), f = SORTS[st.key].val;
    var none = function (v) { return v === null || v === undefined || (typeof v === 'number' && isNaN(v)); };
    return rows.slice().sort(function (a, b) {
      var va = f(a), vb = f(b);
      if (none(va) || none(vb)) return none(va) && none(vb) ? byGain(a, b) : none(va) ? 1 : -1;
      var c = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return c * st.dir || byGain(a, b);
    });
  }
  // the "current" key is named after the Strength measure; top weight is no separate key when it is the measure
  function sortLabel(which, k) { return which === 'lift' && k === 'current' ? SM().label : SORTS[k].label; }
  function sortKeys(which) { return SORT_KEYS[which].filter(function (k) { return !(which === 'lift' && k === 'top' && state.strMetric === 'top'); }); }
  function dirLabel(key, dir) { var e = SORTS[key].ends || ['High first', 'Low first']; return dir === SORTS[key].dir ? e[0] : e[1]; }
  // "Sort by" menu and a direction button above a ladder: every key, at every width (phones hide some columns)
  // Grouping the ladders by muscle group (I-76): Push, Pull, Legs, Core, Cardio and Neutral, the Balance page's
  // groups. An exercise's group comes from its muscle, so it never moves (workout focus would: many lifts appear in
  // more than one focus). One switch groups both ladders; each heading folds its group.
  var GROUP_ORDER = ['Push', 'Pull', 'Legs', 'Core', 'Cardio', 'Other'];
  var ONCE_GROUP = 'Logged once';  // the Strength ladder's last group (I-106)
  var GROUP_HINT = { Push: 'chest, front shoulders, triceps', Pull: 'back, rear shoulders, biceps', Legs: 'quads, hamstrings, glutes, calves', Core: 'abs, lower back', Cardio: '', Other: 'raises and other moves that are neither push nor pull' };
  function exGroup(ex) {
    var st = ex.sessions.length ? ex.sessions[0].topSet : ex.bw.length ? ex.bw[0].set : null;
    return st && GROUP_ORDER.indexOf(st.group) >= 0 ? st.group : 'Other';
  }
  // Grouping is the default (owner, 19 Dec), saved in Settings. A list of under GROUP_MIN exercises, or one whose
  // exercises all fall in one group, stays one list: headings over one or two rows are clutter.
  var GROUP_MIN = 8;
  // I-84 (replaces I-80's average of 4 a group, which turned grouping off for ordinary programmes with one
  // small group): at least two groups of GROUP_BIG or more exercises. Smaller groups still get their heading.
  var GROUP_BIG = 3;
  function canGroup(rows) {
    if (rows.length < GROUP_MIN) return false;
    return groupSplit(rows).filter(function (G) { return G.rows.length >= GROUP_BIG; }).length >= 2;
  }
  // where the switch would sit: the switch, or a quiet note saying why this list isn't grouped
  function groupSlot(ok) {
    return ok ? groupControl() : h('span', { cls: 'grp-none', title: 'Grouping needs 8 or more exercises, with at least two muscle groups of 3 or more', text: 'Too few exercises to group' });
  }
  function groupsFor(rows) { return state.ladderGroup && canGroup(rows); }
  function groupSplit(rows) {
    return GROUP_ORDER.map(function (g) { return { g: g, rows: rows.filter(function (it) { return exGroup(it.ex || it.e) === g; }) }; }).filter(function (x) { return x.rows.length; });
  }
  function groupControl() {
    return h('button', { type: 'button', cls: 'pill grp-tog', 'aria-pressed': String(!!state.ladderGroup), title: 'Group the exercises into push, pull, legs, core and neutral moves',
      onclick: function () {
        state.ladderGroup = !state.ladderGroup;
        var c = {}; for (var k in CFG) c[k] = CFG[k];  // remembered in Settings, like the theme button
        c.groupLadders = state.ladderGroup;
        if (SS) SS.save(c);
        CFG = c;
        render();
      } }, [h('span', { cls: 'lbl-long', text: 'Group by muscle group' }), h('span', { cls: 'lbl-short', 'aria-hidden': 'true', text: 'Groups' })]);
  }
  // A group's heading row: its name, the muscles it covers, and how its exercises moved. Counts, not a median or an
  // average: a group often has 2 to 6 exercises, and a light isolation move's % swings far more than a squat's.
  function groupHead(which, G, ncol, atBest) {
    if (G.g === ONCE_GROUP && !GROUP_HINT[ONCE_GROUP]) GROUP_HINT[ONCE_GROUP] = 'one session in this range, so no change to show yet';
    var key = which + ':' + G.g, closed = !!state.grpClosed[key];
    var c = G.rows.filter(function (it) { return it.change !== null; });
    var up = c.filter(function (it) { return it.change > 0; }).length, down = c.filter(function (it) { return it.change < 0; }).length, same = c.length - up - down;
    var single = G.rows.length - c.length, best = G.rows.filter(atBest).length;
    var parts = [c.length ? up + ' up' : null, same ? same + ' no change' : null, c.length ? down + ' down' : null, single ? single + ' with one session' : null].filter(Boolean).join(', ');
    var btn = h('button', { type: 'button', cls: 'grp-btn', 'aria-expanded': String(!closed),
      onclick: function (ev) { ev.stopPropagation(); state.grpClosed[key] = !closed; render(); } }, [
      h('span', { cls: 'grp-chev', 'aria-hidden': 'true', text: closed ? '▸' : '▾' }),
      h('span', { cls: 'grp-name', text: MIX_LABEL[G.g] || G.g }),
      GROUP_HINT[G.g] ? h('span', { cls: 'grp-hint', text: GROUP_HINT[G.g] }) : null,
      h('span', { cls: 'grp-sum' }, [h('b', { text: G.rows.length + ' exercise' + (G.rows.length === 1 ? '' : 's') }), ' · ' + parts + (best ? ' · ' + best + ' at best' : '')])
    ]);
    return { tr: h('tr', { cls: 'ladder-grp' }, h('td', { colspan: ncol }, btn)), closed: closed };
  }
  // the All-time bests tables' group heading: how many exercises, and how many set a best in the selected range
  function bestsGroupHead(which, G, ncol, nNew) {
    var key = which + ':' + G.g, closed = !!state.grpClosed[key];
    var btn = h('button', { type: 'button', cls: 'grp-btn', 'aria-expanded': String(!closed),
      onclick: function (ev) { ev.stopPropagation(); state.grpClosed[key] = !closed; render(); } }, [
      h('span', { cls: 'grp-chev', 'aria-hidden': 'true', text: closed ? '▸' : '▾' }),
      h('span', { cls: 'grp-name', text: MIX_LABEL[G.g] || G.g }),
      GROUP_HINT[G.g] ? h('span', { cls: 'grp-hint', text: GROUP_HINT[G.g] }) : null,
      h('span', { cls: 'grp-sum' }, [h('b', { text: G.rows.length + ' exercise' + (G.rows.length === 1 ? '' : 's') }), nNew ? ' · ' + nNew + ' with a best in this range' : ''])
    ]);
    return { tr: h('tr', { cls: 'bests-grp', 'data-g': G.g }, h('td', { colspan: ncol }, btn)), closed: closed };
  }
  // I-81: a ladder header as two rows. The column titles pin while scrolling; the legends, in a second row, scroll
  // away with the top of the table, so the pinned header stays short.
  function splitHead(thead) {
    var top = thead.firstChild, leg = h('tr', { cls: 'leg-row' });
    [].forEach.call(top.children, function (th) {
      var lg = [].filter.call(th.children, function (c) { return c.classList && c.classList.contains('legend'); });
      var cell = h('th', { cls: th.className });
      lg.forEach(function (l) { cell.appendChild(l); });
      leg.appendChild(cell);
    });
    thead.appendChild(leg);
    return thead;
  }
  function sortControl(which) {
    var st = sortOf(which), id = 'sort-' + which;
    var sel = h('select', { id: id, cls: 'sort-sel', onchange: function () { setSort(which, sel.value); } },
      sortKeys(which).map(function (k) { return h('option', { value: k, selected: k === st.key, text: which === 'bw' && k === 'gain' ? 'Change %' : sortLabel(which, k) }); }));
    return h('div', { cls: 'ladder-sort' }, [h('label', { for: id, text: 'Sort by' }), sel,
      h('button', { type: 'button', cls: 'pill sort-dir', 'aria-label': 'Reverse the order, now ' + dirLabel(st.key, st.dir).toLowerCase(), title: dirLabel(st.key, st.dir),
        onclick: function () { setSort(which, st.key, -st.dir); } }, [h('span', { cls: 'lbl-long', text: dirLabel(st.key, st.dir) }), h('span', { cls: 'lbl-short', 'aria-hidden': 'true', text: st.dir < 0 ? '↓' : '↑' })])]);
  }
  // a sortable column title: click to sort by it, again to reverse; ▼/▲ on the sorted one
  function sortHead(which, key, kids) {
    var st = sortOf(which), on = st.key === key;
    return h('button', { type: 'button', cls: 'sort-h' + (on ? ' on' : ''), title: 'Sort by ' + sortLabel(which, key).toLowerCase(),
      onclick: function (ev) { ev.stopPropagation(); setSort(which, key, on ? -st.dir : null); } },
      kids.concat([h('span', { cls: 'sort-ind', 'aria-hidden': 'true', text: on ? (st.dir < 0 ? ' ▼' : ' ▲') : '' })]));
  }
  function ariaSort(which, key) { var st = sortOf(which); return st.key === key ? (st.dir < 0 ? 'descending' : 'ascending') : null; }
  function rangeFor(id) { var keep = state.preset; state.preset = id; var rr = getRange(); state.preset = keep; return rr; }
  function rangeToCompare(r) {
    var ids = PRESETS.filter(function (p) { return p.weeks; }).map(function (p) { return p.id; }).concat(['all']);
    for (var i = 0; i < ids.length; i++) {
      var rr = rangeFor(ids[i]);
      if (rr.len > r.len && strengthRows(rr).concat(bwRows(rr)).some(function (x) { return x.pct !== null; }))
        return { id: ids[i], label: ids[i] === 'all' ? 'all your weeks' : fWeeks(rr.weeks) };
    }
    return null;
  }
  function rangeButton(alt) {
    return h('button', { cls: 'linkbtn range-go', text: 'Show ' + alt.label + ' →', onclick: function () { state.preset = alt.id; render(); } });
  }
  // One line per lift: its latest est. 1RM in the range and the set it came from, newest first. Rows open
  // the exercise's detail on the Strength tab.
  function baselineList(rows, max) {
    var list = rows.slice().sort(function (a, b) { return b.se[b.se.length - 1].d - a.se[a.se.length - 1].d; });
    var shown = max ? list.slice(0, max) : list;
    var ul = h('ul', { cls: 'baselines' }, shown.map(function (it) {
      var last = it.se[it.se.length - 1], met = it.met || METRICS.e1rm, mset = it.bw ? null : met.set(last);
      // exFocus: the selection is made under this focus, so the Strength view keeps it open
      var go = function () { openExercise(it.ex, it.bw); };
      return h('li', { tabindex: '0', role: 'button', 'aria-label': it.ex.name + (it.bw ? ', best set ' + fBw(it.current, it.unit) : ', ' + met.long + ' ' + fKg(it.current) + ' ' + uOf(it.ex)), onclick: go,
        onkeydown: function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } } }, [
        exIcon(it.ex, 28),
        h('div', { cls: 'bl-name' }, [h('div', { cls: 'ex-name', text: it.ex.base }), h('div', { cls: 'ex-sub', text: (equipOf(it.ex, it.bw) ? equipOf(it.ex, it.bw) + ' · ' : '') + fDate(last.d, false) })]),
        it.bw ? h('div', { cls: 'bl-val' }, [h('div', { cls: 'big', text: fBw(it.current, it.unit) }), h('div', { cls: 'ex-sub', text: it.unit === 's' ? 'longest hold' : 'best set, bodyweight' })]) :
        h('div', { cls: 'bl-val' }, [h('div', { cls: 'big' }, [fKg(it.current), h('span', { cls: 'unit', text: uOf(it.ex) })]),
          h('div', { cls: 'ex-sub', text: met.lower + ' · ' + fKg(mset.kg) + ' × ' + mset.reps })])
      ]);
    }));
    return list.length > shown.length ? [ul, h('p', { cls: 'note', text: '+ ' + (list.length - shown.length) + ' more on the Strength tab.' })] : [ul];
  }
  var BASELINE_NOTE = 'Each exercise has one session so far: these are your starting points. Log one again to see whether it is going up.';

  // Best est. 1RM up to a date, from every workout (any focus), so a gain can be read as new strength or
  // regained strength. Same rule as PRs: sessions with a set of 12 reps or fewer, unless there are none.
  function bestBy(ex, end, met) {
    met = met || METRICS.e1rm;
    var upto = ex.sessions.filter(function (x) { return x.d <= end; });
    var rel = upto.filter(met.rel); if (!rel.length) rel = upto;
    return rel.reduce(function (m, x) { return !m || met.v(x) > met.v(m) ? x : m; }, null);
  }
  // "+20% (+28 kg)": est. 1RM change across the range (changeEnds: best early → best recent reliable session)
  function fPctKg(it) { var up = it.change > 0; return (up ? '+' : '−') + f0(Math.abs(it.pct)) + '% (' + (up ? '+' : '−') + fKg(Math.abs(it.change)) + ' ' + WU + ')'; }
  // An exercise session is a PR if it set any record: est. 1RM, heaviest weight (I-61, owner 21 Dec: Hevy counts it
  // as a full record) or best set volume (I-35). Counted once per session, so a set that beats several records is
  // still one PR (owner, 19 Dec).
  function isPr(se) { return se.prE || se.prW || se.prV; }
  // Last PR cell with no PR (I-55): the first session is the baseline, so its best isn't a PR. Say so rather than
  // "none yet" beside an all-time best from that same session.
  function isBaseline(it) { var first = it.bw ? it.ex.bw[0] : it.ex.sessions[0]; return !!(it.best && first && it.best.d === first.d); }
  function noPrText(it) { return isBaseline(it) ? 'baseline' : 'none yet'; }
  function noPrTip(it) { return isBaseline(it) ? 'The best is still the first session, which sets the baseline. A PR is a later session that beats it.' : null; }
  // unit for an exercise's est. 1RM: "kg added" on weighted bodyweight moves, whose weight is only the belt or vest
  // (SetScape doesn't ask for body weight; I-50)
  function uOf(ex) { return WU + (ex && ex.added ? ' added' : ''); }
  function fPctBest(p) { return p >= 99.95 ? 'at best' : f0(Math.min(p, 99.4)) + '% of best'; }

  // ======================================================================== tooltip
  var tip = h('div', { cls: 'tip', hidden: true, role: 'status' });
  function showTip(ev, dateLine, val, ctx) {
    tip.textContent = '';
    append(tip, [h('div', { cls: 't-date', text: dateLine }), h('div', { cls: 't-val', text: val }), ctx ? h('div', { cls: 't-ctx', text: ctx }) : null]);
    tip.hidden = false;
    var x = (ev.clientX !== undefined ? ev.clientX : 0), y = (ev.clientY !== undefined ? ev.clientY : 0);
    if (ev.type === 'focus' && ev.target.getBoundingClientRect) { var bb = ev.target.getBoundingClientRect(); x = bb.right; y = bb.top; }
    var w = tip.offsetWidth, hh = tip.offsetHeight;
    var left = Math.min(window.innerWidth - w - 8, x + 12), top = y - hh - 10;
    if (top < 4) top = y + 16;
    tip.style.left = Math.max(4, left) + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip() { tip.hidden = true; }
  // smooth scrolling, unless the system asks for reduced motion
  function smoothOrNot() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }
  // a chart with marks to focus is a labelled group, not an image (see interact)
  function chartRoles(root) {
    Array.prototype.forEach.call(root.querySelectorAll('svg[role="img"]'), function (svg) {
      if (svg.querySelector('[tabindex]')) svg.setAttribute('role', 'group');
    });
  }
  // charts drawn outside render() (the workout sheet, overlays, a card redrawn in place) get the same pass
  (function () {
    if (!window.MutationObserver) return;
    var pending = false;
    var start = function () {
      new MutationObserver(function () {
        if (pending) return;
        pending = true;
        requestAnimationFrame(function () { pending = false; chartRoles(document.body); });
      }).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  })();
  // attach hover/focus/click to an svg/html element
  function interact(elm, tipFn, onClick, label) {
    elm.setAttribute('tabindex', '0');
    // A chart mark that can take focus needs a name and a role, or a screen reader lands on nothing: with no
    // label given, it reads its tooltip. chartRoles() then turns its chart from an image into a group, since
    // everything inside role="img" is hidden from screen readers (release QA, 21 Dec).
    if (!label) { var t0 = tipFn(); label = t0 ? t0.filter(Boolean).join(', ') : ''; }
    if (label) elm.setAttribute('aria-label', label);
    if (elm.namespaceURI === NS && !elm.hasAttribute('role')) elm.setAttribute('role', onClick ? 'button' : 'img');
    var show = function (ev) { var t = tipFn(); showTip(ev, t[0], t[1], t.slice(2).filter(Boolean).join(' · ') || null); };
    // the tooltip is a live region for keyboard focus only: rewritten on every mouse move it chattered in a
    // screen reader (release QA, 21 Dec)
    elm.addEventListener('mousemove', function (ev) { tip.setAttribute('aria-live', 'off'); show(ev); });
    elm.addEventListener('focus', function (ev) { tip.setAttribute('aria-live', 'polite'); show(ev); });
    elm.addEventListener('mouseleave', hideTip);
    elm.addEventListener('blur', hideTip);
    if (onClick) {
      elm.style.cursor = 'pointer';
      elm.addEventListener('click', function (ev) { hideTip(); onClick(ev); });
      elm.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); hideTip(); onClick(ev); } });
    }
  }

  // a term with a plain-English explanation (owner, 18 Dec): dotted underline; hover, focus or tap shows it
  function explain(elm, term, body) {
    elm.classList.add('jargon');
    elm.setAttribute('tabindex', '0');
    elm.setAttribute('aria-label', term + '. ' + body);
    var show = function (ev) { showTip(ev, term, '', body); tip.classList.add('explain'); };
    var hide = function () { tip.classList.remove('explain'); hideTip(); };
    elm.addEventListener('mouseenter', show);
    elm.addEventListener('focus', show);
    elm.addEventListener('mouseleave', hide);
    elm.addEventListener('blur', hide);
    return elm;
  }
  // the app's terms, explained once so every legend says the same
  function J(key) {
    var T = { primary: ['Primary muscle', 'The main muscle an exercise trains. Each set counts in full.'],
      secondary: ['Secondary muscles (½)', 'Muscles an exercise also works, like triceps on a bench press. Each set counts as half a set for them, as in Hevy. Turn it off in the Balance tab.'],
      prior: ['Prior period', 'The thin bar under each group: its working sets in the ' + (getRange().weeks || '') + ' weeks before this range.'],
      e1rm: ['Est. 1RM', 'Estimated one-rep max: the most you could lift once, worked out from a set’s weight and reps ' + (CFG.e1rm === 'hevy' ? 'the same way Hevy does it, so the numbers match Hevy’s' : 'with the ' + e1rmLabel() + ' formula (chosen in Settings), so the numbers differ a little from Hevy’s') + '. Only sets of ' + MAX_RELIABLE_REPS + ' reps or fewer count here, as estimates from more reps are rough. The change compares your best early sessions with your best recent ones.'],
      bestset: ['Best set', 'Bodyweight moves: the most reps in a set, or the longest hold. The change compares your best early sessions with your best recent ones.'],
      avg: [ROLL + '-workout average', 'The average of your last ' + ROLL + ' workouts in that focus, so one heavy or light day doesn’t swing the line.'],
      noload: ['No load', 'A workout with no weighted sets (bodyweight or cardio only), so it has no volume. It sits on the floor of its row.'],
      setsday: ['Working sets a workout', 'Each square is a day, coloured by its workout’s working sets (every set except warm-ups), in three steps: under 10, 10 to 19, and 20 or more. A day with two or three workouts is split, each part in its own workout’s colour; four or more show their count and open a list. An empty square is a rest day. Select a day to open its workout.'],
      typical: ['Typical start', 'The middle start time of the workouts in each time slot: half started earlier, half later. The bar beside it spans the middle half of them.'],
      streak: ['Streak', 'Weeks in a row with ' + tgtRule() + ' (' + DAYS[0] + '–' + DAYS[6] + ')' + (CFG.cardioCounts ? '' : ', not counting cardio-only workouts') + ', across all your data since ' + fMonthYear(M.dataStart) + '. The week in progress can add to a streak but never breaks it.' + (TGT ? ' Hevy’s own streak counts weeks with any workout, so it can be longer.' : ' The same rule as Hevy’s own streak.')],
      wip: ['This week so far', 'The week in progress, on a faint band. It joins the totals and comparisons once the week ends.'],
      target: ['Weekly target', 'A week is on target with at least ' + TARGET + ' workout' + (TARGET === 1 ? '' : 's') + '. Change the target in Settings.'],
      missed: ['Missed week', 'A complete week with fewer than ' + TARGET + ' workouts.'],
      stretch: ['Stretch goal', 'Weeks with ' + STRETCH + ' or more workouts get a star. Change it in Settings.'],
      points: ['Change in points', 'Percentage points: how much a share moved. 30% to 40% is +10 points, not +33%.'],
      sets: ['Working sets', 'Every set except warm-ups. (Hevy counts warm-ups in its sets per muscle group.)'],
      volume: ['Working volume', 'Weight × reps, added up over your working sets. Warm-ups don’t count, even weighted ones: Hevy includes them if its warm-up setting is on, so its volume can be higher. For pull-ups, dips and similar, only the weight you add counts: unlike Hevy, SetScape doesn’t know your body weight.'],
      prs: ['PRs', 'Exercise sessions that set a new all-time best: est. 1RM, heaviest weight or best set volume (weight × reps of one set), or for bodyweight moves the most reps or longest hold. A session counts once, however many records it set (Hevy gives a medal for each, so its count can be higher).'],
      prcols: ['PR columns', PR_COLS_TIP] };
    return T[key];
  }

  // ======================================================================== svg helpers
  function lin(d0, d1, r0, r1) {
    var k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
    var f = function (v) { return d1 === d0 ? (r0 + r1) / 2 : r0 + (v - d0) * k; };
    return f;
  }
  // Top-set weight scale: the low end reaches down to at least 60% of the heaviest, so a single 2.5 kg step
  // down reads as a small dip rather than falling to the floor of a tight scale.
  function topExtent(vals) {
    var hi = Math.max.apply(null, vals);
    return niceExtent(vals.concat([hi * 0.6]), 0.2);
  }
  function niceExtent(vals, padFrac) {
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = (hi - lo || Math.max(1, hi * 0.05)) * (padFrac || 0.12);
    return [lo - pad, hi + pad];
  }
  // Round-number axis ticks inside [lo, hi]: the 1-2-5 × 10^k step (0.1 kg and up) whose tick count is closest
  // to n, at least 2 if possible, larger step on a tie. Labels sit at their true values, so two can't round alike.
  function niceTicks(lo, hi, n) {
    var best = null;
    for (var e = -1; e <= 6; e++) [1, 2, 5].forEach(function (f) {
      var step = f * Math.pow(10, e), a = Math.ceil(lo / step - 1e-9), b = Math.floor(hi / step + 1e-9), cnt = b - a + 1;
      if (cnt < 1 || cnt > 12) return;
      var score = Math.abs(cnt - n) + (cnt < 2 ? 10 : 0);
      if (!best || score < best.score || (score === best.score && step > best.step)) best = { score: score, step: step, a: a, b: b };
    });
    var out = [];
    if (best) for (var k = best.a; k <= best.b; k++) out.push(Math.round(k * best.step * 10) / 10 + 0);  // + 0 turns -0 into 0 (it printed as "-0")
    return out;
  }
  function svgBox(w, hgt, label) {
    return s('svg', { width: w, height: hgt, viewBox: '0 0 ' + w + ' ' + hgt, role: 'img', 'aria-label': label });
  }
  function pathOf(pts, step) {
    var d = '';
    pts.forEach(function (p, i) {
      if (!i) d += 'M' + p[0].toFixed(1) + ',' + p[1].toFixed(1);
      else if (step) d += 'H' + p[0].toFixed(1) + 'V' + p[1].toFixed(1);
      else d += 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1);
    });
    return d;
  }
  function diamond(x, y, r) { return 'M' + x + ',' + (y - r) + 'L' + (x + r) + ',' + y + 'L' + x + ',' + (y + r) + 'L' + (x - r) + ',' + y + 'Z'; }
  // rounded top on bars (4px data-end), anchored to baseline
  function barPath(x, w, y0, y1) {
    var top = Math.min(y0, y1), bot = Math.max(y0, y1), r = Math.min(4, w / 2, bot - top);
    if (y1 <= y0) return 'M' + x + ',' + bot + 'V' + (top + r) + 'Q' + x + ',' + top + ' ' + (x + r) + ',' + top + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + top + ' ' + (x + w) + ',' + (top + r) + 'V' + bot + 'Z';
    return 'M' + x + ',' + top + 'V' + (bot - r) + 'Q' + x + ',' + bot + ' ' + (x + r) + ',' + bot + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + bot + ' ' + (x + w) + ',' + (bot - r) + 'V' + top + 'Z';
  }
  // The title of a time axis whose marks are weeks ("Week"), set bold beside the small month labels.
  function axisTitle(x0, y0, text) { return s('text', { x: x0, y: y0, text: text, style: 'font-weight:700' }); }
  function monthTicks(a, b) {
    var out = [], d = new Date(a * 864e5);
    var m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    if (b - a < 40) { for (var k = weekStart(a) + 7; k <= b; k += 7) out.push({ d: k, label: fDate(k, false) }); return out; }
    var step = b - a > 400 ? 3 : b - a > 200 ? 2 : 1;
    var i = 0;
    while (m.getTime() / 864e5 <= b) {
      if (i % step === 0) out.push({ d: Math.round(m.getTime() / 864e5), label: MON[m.getUTCMonth()] + (m.getUTCMonth() === 0 ? ' ' + m.getUTCFullYear() : '') });
      m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)); i++;
    }
    return out;
  }
  // title (optional): an axis title at the left end, e.g. "Week"; tick labels that would run into it are left out
  function xAxis(g, x, a, b, y, w, title) {
    g.appendChild(s('line', { x1: 0, x2: w, y1: y, y2: y, stroke: 'var(--rule)' }));
    if (title) g.appendChild(axisTitle(0, y + 14, title));
    var lastR = -1e9;  // a label that would touch the one before it is left out ("Jan 2026" ran into "Mar" on phones)
    monthTicks(a, b).forEach(function (t) {
      var xx = x(t.d), half = textW(t.label, 12) / 2;
      if (xx < 0 || xx > w || (title && xx < 46) || xx - half < lastR + 6) return;
      lastR = xx + half;
      g.appendChild(s('line', { x1: xx, x2: xx, y1: y, y2: y + 3, stroke: 'var(--rule)' }));
      g.appendChild(s('text', { x: xx, y: y + 14, 'text-anchor': 'middle', text: t.label }));
    });
  }
  var PR_COLS_TIP = 'A PR is a session that set a new all-time best est. 1RM, heaviest weight or best set volume, counted once per session, whichever Strength measure is shown.';
  function legend(items) {
    return h('div', { cls: 'legend' }, items.map(function (it) {
      if (typeof it === 'string') return h('span', { text: it });
      if (it.text) { var tj = J(it.tip); return explain(h('span', { text: it.text }), tj[0], tj[1]); }
      // a colour ramp as one item, "Fewer ■ ■ ■ More", its squares close together (owner, 19 Dec: as separate
      // items each square took the full gap, so "Fewer" stood apart and "More" clung to the last square)
      if (it.shape === 'ramp') return h('span', { cls: 'lg-ramp' }, [it.lo || 'Fewer'].concat([1, 2, 3].map(function (k) { return h('span', { cls: 'sq', style: 'background:var(--ramp-' + k + ')' }); }), [it.hi || 'More']));
      var mark;
      if (it.shape === 'line') mark = h('span', { cls: 'sq', style: 'height:2px;width:14px;vertical-align:3px;background:' + it.color });
      // dashed and dotted keys drawn with the charts' own patterns (5 on 3 off, 2 on 3 off): a 14px CSS dashed
      // border drew as one solid line, so "Avg this period" looked like a plain line (I-96)
      else if (it.shape === 'dotted') mark = h('span', { cls: 'sq', style: 'height:2px;width:15px;vertical-align:3px;background:repeating-linear-gradient(90deg,' + it.color + ' 0 2px,transparent 2px 5px)' });
      else if (it.shape === 'dash') mark = h('span', { cls: 'sq', style: 'height:2px;width:16px;vertical-align:3px;background:repeating-linear-gradient(90deg,' + it.color + ' 0 5px,transparent 5px 8px)' });
      else if (it.shape === 'ring') mark = h('span', { cls: 'dot', style: 'background:transparent;box-shadow:inset 0 0 0 2px ' + it.color });
      else if (it.shape === 'diamond') mark = h('span', { style: 'color:' + it.color, text: '◆ ' });
      else if (it.shape === 'prior') mark = h('span', { cls: 'sq', style: 'height:3px;width:14px;vertical-align:2px;background:var(--text-muted);opacity:0.6' });  // the thin prior-period bar
      else if (it.shape === 'wip') mark = h('span', { cls: 'sq wip-key' });  // the faint week-in-progress band (I-41)
      // I-107: missed weeks carry a cue besides coral: half-height squares in the weeks strip (the × once under the
      // weekly load bars went with their target colours, 20 Dec)
      else if (it.shape === 'half') mark = h('span', { cls: 'sq', style: 'height:5px;vertical-align:0;background:' + it.color });
      else if (it.shape === 'missx') mark = h('span', { cls: 'miss-x', style: 'color:' + it.color }, [h('span', { cls: 'sq', style: 'background:' + it.color }), '×']);
      else if (it.shape === 'star') mark = h('span', { style: 'color:' + it.color, text: '★ ' });
      else if (it.shape === 'sq') mark = h('span', { cls: 'sq', style: 'background:' + it.color + (it.outline ? ';border:1px solid var(--text-muted);background:transparent' : '') });
      else mark = h('span', { cls: 'dot', style: 'background:' + it.color });
      if (it.tip) { var j = J(it.tip); return h('span', null, [mark, explain(h('span', { text: it.label }), j[0], j[1])]); }
      return h('span', null, [mark, it.label]);
    }));
  }
  // q (Q1–Q4) stays in the calls as a note of which spec question a chart answers; it isn't shown
  function chartTitle(q, pre, bold, post) {
    return h('h2', { cls: 'ctitle' }, [pre, h('b', { text: bold }), post || '']);
  }
  // an Overview card's title carries its tab's icon, tying the card to the tab it opens (owner, 18 Dec)
  function cardTitle(icon, q, pre, bold, post) {
    // the words sit in their own span: as loose flex items their spaces would collapse
    return h('h2', { cls: 'ctitle has-icon' }, [h('span', { cls: 'ct-icon', 'aria-hidden': 'true' }, tabIcon(icon)), h('span', null, [pre, h('b', { text: bold }), post || ''])]);
  }
  // text width in px at the app's font, for labels that must fit a column
  var measureCtx = null;
  function textW(str, px, weight) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = (weight || 400) + ' ' + px + 'px ' + getComputedStyle(document.body).fontFamily;
    return measureCtx.measureText(str).width;
  }
  // the first candidate that fits, else the last one cut short with an ellipsis
  function fitText(cands, px, maxW) {
    for (var i = 0; i < cands.length; i++) if (cands[i] && textW(cands[i], px) <= maxW) return cands[i];
    var t = cands[cands.length - 1] || '';
    while (t.length > 1 && textW(t + '…', px) > maxW) t = t.slice(0, -1);
    return t.replace(/[\s\-–(]+$/, '') + '…';
  }
  // content width: clientWidth includes padding, and SetScape's cards have side padding (charts drew 40px too wide)
  function widthOf(elm, fallback) {
    // the exact (fractional) width, not clientWidth: that rounds, so at some window sizes and zoom levels it
    // came out a fraction of a pixel wider than the box and the chart drew a needless scrollbar (owner, 18 Dec)
    var cw = elm && elm.clientWidth ? elm.getBoundingClientRect().width : 0;
    if (cw) { var cs = getComputedStyle(elm); cw -= parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth); }
    return Math.max(240, Math.floor(cw || fallback || 600));
  }

  // ======================================================================== body map
  // Neutral front/back figure in a 100 x 192 box. Shapes are drawn for the figure's left half
  // (x <= 50) and mirrored. Each muscle shape is keyed to a Hevy muscle group name.
  var BODY_BASE = [ // fill only, no stroke, so the mirror seam never shows
    'M50,26C44,26 38,28 31,31C27,33 26,37 27,41L31,58C33,66 35,74 35,84C34,90 34,95 36,100L50,103Z',
    'M27,35C23,37 21,45 21,53C21,61 22,67 23,71L30,71C31,63 32,55 32,45Z',
    'M22,69C19,77 17,87 17,95L22,96C25,87 28,79 30,70Z',
    'M15,96C13,100 14,106 17,109C20,109 22,104 22,97Z',
    'M36,95C33,108 34,124 37,140L49.9,140L50,100Z',
    'M37,138C35,150 36,166 39,181L47,181C48,166 48,150 48,138Z',
    'M38,180L47,180L48,187C44,188 39,188 35,187Z'
  ];
  var BODY = {
    front: [
      ['Neck', 'M46,20L50,20L50,27L45,26Z'],
      ['Traps', 'M45,25C41,27 37,29 33,31L40,32.5L46,30Z'],
      ['Shoulders', 'M31,31.5C26,32 22.5,36 22.5,43C25,46.5 28.5,46 31,44C33,40 34,35.5 35,33Z'],
      ['Chest', 'M49.5,34C44,32.5 38.5,33 35,35C32.5,39 32.5,45 35.5,49C40,52 46,52 49.5,50Z'],
      ['Biceps', 'M24.5,47C22.5,52 22.5,60 24.5,66C27.5,67.5 30,65 31,60C32,54 31.5,48 29.5,45.5Z'],
      ['Forearms', 'M23,71C20,78 18,86 18,94L21.5,95C24.5,87 27.5,79 29.5,71Z'],
      ['Abdominals', 'M49.5,53.5L43,54C42,62 42,74 43,84C44,90 46,95 49.5,97Z'],
      ['Abductors', 'M36.5,90C34.5,95 34.5,101 36,107L38.5,103L39,94Z'],
      ['Quadriceps', 'M37.5,101C35.5,111 35.5,124 38,136L45.5,136C46.5,126 46.5,114 44.5,105L40,98Z'],
      ['Adductors', 'M45,104C46.5,111 47.5,119 47.5,127L49.5,123L49.5,103Z'],
      ['Calves', 'M38,146C36.5,155 37.5,165 40,173L42.5,172C42.5,163 41.5,154 40.5,146Z']
    ],
    back: [
      ['Traps', 'M50,22L45,24C41,27 36,29.5 33,31.5L41,35.5L46.5,47L50,55Z'],
      ['Shoulders', 'M31,31.5C26,32 22.5,36 22.5,43C25,46.5 28.5,46 31,44C33,40 34,35.5 35,33Z'],
      ['Upper Back', 'M40.5,36.5L34.5,35.5C33.5,40.5 34,46 37,50.5L45.5,49.5Z'],
      ['Triceps', 'M24.5,46C22.5,52 22.5,59 24.5,66L30,64C31,58 31,51 29.5,45Z'],
      ['Forearms', 'M23,71C20,78 18,86 18,94L21.5,95C24.5,87 27.5,79 29.5,71Z'],
      ['Lats', 'M36.5,52C34.5,57 34,63 35.5,70C38,75 41.5,79 45,81L45.5,62L45.5,51.5Z'],
      ['Lower Back', 'M49.5,58L47,60L46.5,84C47,88 48,90 49.5,91Z'],
      ['Abductors', 'M36.5,88C34.5,92 34,97 35,102L37.5,99L38.5,90Z'],
      ['Glutes', 'M49.5,92C44,90 39.5,92 37.5,97C36.5,103 39,109 44,111C47,111.5 49,110 49.5,108Z'],
      ['Hamstrings', 'M37.5,113C36.5,122 37,132 39,140L47.5,140C48.5,130 48.5,120 47.5,114Z'],
      ['Calves', 'M38,146C36,154 37,164 40,172L47,172C48,164 48,154 46,146Z']
    ]
  };
  var BODY_MUSCLES = ['Chest', 'Shoulders', 'Biceps', 'Triceps', 'Forearms', 'Abdominals', 'Traps', 'Neck', 'Upper Back', 'Lats', 'Lower Back',
    'Glutes', 'Abductors', 'Adductors', 'Quadriceps', 'Hamstrings', 'Calves'];
  // fixed heat scales so maps can be compared side by side
  var WEEK_BINS = [5, 10];    // working sets per week: under 5, 5 to under 10, 10+
  var WORKOUT_BINS = [3, 6];  // working sets in one workout: under 3, 3 to under 6, 6+
  function heatColor(v, bins) { return !(v > 0) ? null : v < bins[0] ? 'var(--ramp-1)' : v < bins[1] ? 'var(--ramp-2)' : 'var(--ramp-3)'; }

  // one side of the figure. fillOf(muscle) -> colour or null; tipFn(muscle) -> tooltip lines or null
  function bodySide(side, fillOf, tipFn, label) {
    var g = s('g');
    var half = function (draw) {
      var a = s('g'), b = s('g', { transform: 'translate(100,0) scale(-1,1)' });
      draw(a); draw(b); g.appendChild(a); g.appendChild(b);
    };
    g.appendChild(s('ellipse', { cx: 50, cy: 11, rx: 7.5, ry: 9.5, fill: 'var(--body)' }));
    half(function (p) { BODY_BASE.forEach(function (d) { p.appendChild(s('path', { d: d, fill: 'var(--body)' })); }); });
    var shapes = [];
    half(function (p) {
      BODY[side].forEach(function (m) {
        var f = fillOf(m[0]);
        var el = s('path', { 'data-hl': m[0], d: m[1], fill: f || 'var(--body)', stroke: f ? 'var(--bg)' : 'var(--body-line)', 'stroke-width': f ? 0.6 : 0.5, 'stroke-linejoin': 'round' });
        p.appendChild(el);
        shapes.push([m[0], el]);
      });
    });
    if (tipFn) shapes.forEach(function (x) { var t = tipFn(x[0]); if (t) interact(x[1], function () { return t; }, null, x[0]); });
    if (label) g.appendChild(s('text', { x: 50, y: 199, 'text-anchor': 'middle', text: label, style: 'font-size:8px;letter-spacing:0.06em' }));
    return g;
  }
  // front + back pair. vals: { muscle: value }; returns an <svg>
  function bodyPair(vals, bins, w, ariaLabel, tipFn, opts) {
    opts = opts || {};
    var labels = opts.labels !== false, H = labels ? 202 : 192, scale = w / 210;
    var svg = svgBox(w, Math.round(H * scale), ariaLabel);
    svg.setAttribute('viewBox', '0 0 210 ' + H);
    var fillOf = opts.fillOf || function (m) { return heatColor(vals[m], bins); };
    var f = bodySide('front', fillOf, tipFn, labels ? 'FRONT' : null), b = bodySide('back', fillOf, tipFn, labels ? 'BACK' : null);
    b.setAttribute('transform', 'translate(110,0)');
    svg.appendChild(f); svg.appendChild(b);
    return svg;
  }
  // I-109: the body map's change view. A diverging scale on the change in working sets per week against the
  // prior period: teal for more, coral for fewer (as the Overview's biggest rise and drop), two steps each way,
  // and a pale grey for about the same (within 1 set a week). A muscle with no sets in either period stays outlined.
  var CHG_BINS = [1, 3];
  function changeColor(d, either) {
    if (!either) return null;
    var a = Math.abs(d);
    if (a < CHG_BINS[0]) return 'var(--chg-0)';
    return d > 0 ? (a < CHG_BINS[1] ? 'var(--chg-up1)' : 'var(--chg-up2)') : (a < CHG_BINS[1] ? 'var(--chg-dn1)' : 'var(--chg-dn2)');
  }
  function changeLegend(title) {
    return legend([title, { shape: 'sq', color: 'var(--chg-dn2)', label: 'Down ' + CHG_BINS[1] + '+' }, { shape: 'sq', color: 'var(--chg-dn1)', label: 'Down ' + CHG_BINS[0] + '–' + CHG_BINS[1] },
      { shape: 'sq', color: 'var(--chg-0)', label: 'About the same' }, { shape: 'sq', color: 'var(--chg-up1)', label: 'Up ' + CHG_BINS[0] + '–' + CHG_BINS[1] },
      { shape: 'sq', color: 'var(--chg-up2)', label: 'Up ' + CHG_BINS[1] + '+ sets/wk' }, { shape: 'sq', outline: true, label: 'None either period' }]);
  }
  function heatLegend(title, bins, unit) {
    return legend([title, { shape: 'sq', color: 'var(--ramp-1)', label: 'Under ' + bins[0] }, { shape: 'sq', color: 'var(--ramp-2)', label: bins[0] + ' to under ' + bins[1] },
      { shape: 'sq', color: 'var(--ramp-3)', label: bins[1] + '+' + (unit ? ' ' + unit : '') }, { shape: 'sq', outline: true, label: 'None' }]);
  }
  // sets per muscle (primary + credited secondary when on) between two days, per week
  function muscleRates(a, b) {
    var g = muscleStats(a, b), days = Math.max(1, Math.min(b, M.today) - Math.max(a, M.dataStart) + 1), out = {}, total = {};
    Object.keys(g).forEach(function (k) { total[k] = mval(g[k], 'sets'); out[k] = total[k] / (days / 7); });
    return { perWeek: out, total: total, stats: g, days: days };
  }
  function offFigure(total) {
    var extra = Object.keys(total).filter(function (k) { return BODY_MUSCLES.indexOf(k) < 0 && total[k] > 0; })
      .sort(function (a, b) { return total[b] - total[a]; });
    return extra.length ? 'Not on the figure: ' + extra.map(function (k) { return k + ' ' + fSets(total[k]) + ' sets'; }).join(', ') + '.' : null;
  }

  // ======================================================================== exercise pictograms
  // Our own flat pictograms in a 48 x 48 box: a stick figure in a pose for the movement, plus its
  // equipment. The body part the primary muscle sits on is drawn in --good; equipment in --context.
  // A figure: head [x, y], torso [S, P], arms [[S, E, H], ...], legs [[P, K, F], ...], extra segments.
  var PART_OF = { Chest: 'torso', 'Upper Back': 'torso', Lats: 'torso', 'Lower Back': 'torso', Abdominals: 'torso', Traps: 'torso', Neck: 'torso',
    'Full Body': 'all', Shoulders: 'upper', Biceps: 'upper', Triceps: 'upper', Forearms: 'fore',
    Quadriceps: 'thigh', Hamstrings: 'thigh', Glutes: 'thigh', Abductors: 'thigh', Adductors: 'thigh', Calves: 'shin', Cardio: 'legs' };
  function P(x, y) { return [x, y]; }
  // equipment helpers (return primitive lists)
  function eqFor(equip, x, y) { // what is held at a hand
    if (/kettlebell/i.test(equip)) return [['kb', x, y]];
    if (/barbell/i.test(equip)) return [['plate', x, y]];
    if (/dumbbell/i.test(equip)) return [['db', x, y]];
    if (/plate/i.test(equip)) return [['plate', x, y]];
    return [['grip', x, y]];
  }
  function cableTo(x, y, x2, y2) { return [['ln', [x, y, x2, y2], 1], ['pulley', x2, y2]]; }
  var FRONT_LEGS = function () { return [[P(22, 28), P(21, 36), P(21, 44)], [P(26, 28), P(27, 36), P(27, 44)]]; };
  var POSES = {
    stand: function () { return { head: P(24, 6), torso: [P(24, 12), P(24, 26)], arms: [[P(24, 12), P(24, 19), P(24, 26)]], legs: [[P(24, 26), P(24, 35), P(24, 44)]] }; },
    // I-124 (21 Dec): the fallback for a name no rule knows, a front-on flex that reads as "exercise" rather than a
    // figure standing still; the primary muscle is still lit
    flex: function () {
      return { head: P(24, 8), torso: [P(24, 14), P(24, 28)], arms: [[P(19, 15), P(12, 15), P(11, 8)], [P(29, 15), P(36, 15), P(37, 8)]],
        legs: FRONT_LEGS(), extra: [[P(19, 15), P(29, 15), 'torso']] };
    },
    pushUp: function () {
      return { head: P(39, 24), torso: [P(34, 28), P(18, 31)], arms: [[P(34, 28), P(34, 35), P(34, 41)]], legs: [[P(18, 31), P(11, 34), P(4, 38)]], eq: [['ln', [2, 42, 46, 42], 1]] };
    },
    pike: function () {
      return { head: P(32, 36), torso: [P(29, 31), P(22, 18)], arms: [[P(29, 31), P(31, 36), P(33, 41)]], legs: [[P(22, 18), P(16, 30), P(10, 41)]], eq: [['ln', [2, 42, 46, 42], 1]] };
    },
    hipThrust: function (eq) { // shoulders on a bench, hips up
      return { head: P(6, 24), torso: [P(11, 27), P(24, 24)], arms: [[P(11, 27), P(17, 27), P(23, 23)]], legs: [[P(24, 24), P(33, 25), P(34, 40)]],
        eq: [['pad', 2, 29, 13, 3], ['ln', [8, 32, 8, 41], 1.5], ['ln', [2, 42, 46, 42], 1]].concat(eqFor(eq, 24, 21)) };
    },
    bridge: function () { // on the floor
      return { head: P(5, 37), torso: [P(10, 39), P(22, 31)], arms: [[P(10, 39), P(16, 41), P(22, 41)]], legs: [[P(22, 31), P(31, 29), P(34, 41)]], eq: [['ln', [2, 43, 46, 43], 1]] };
    },
    facePull: function () { // standing, hands pulled to the face, cable from the front
      return { head: P(20, 6), torso: [P(20, 12), P(20, 26)], arms: [[P(20, 12), P(31, 12), P(27, 5)]], legs: [[P(20, 26), P(20, 35), P(20, 44)]],
        eq: cableTo(27, 5, 45, 8).concat([['grip', 27, 5]]) };
    },
    uprightRow: function (eq) { // front view, elbows high
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: [[P(19, 14), P(13, 11), P(21, 18)], [P(29, 14), P(35, 11), P(27, 18)]],
        legs: FRONT_LEGS(), extra: [[P(19, 14), P(29, 14), 'torso']], eq: /dumbbell|kettlebell/i.test(eq) ? eqFor(eq, 21, 19).concat(eqFor(eq, 27, 19)) : [['ln', [15, 18, 33, 18], 2]] };
    },
    swing: function (eq) { // kettlebell at shoulder height, arms straight
      return { head: P(20, 6), torso: [P(20, 12), P(19, 26)], arms: [[P(20, 12), P(28, 14), P(36, 15)]], legs: [[P(19, 26), P(17, 35), P(17, 44)], [P(19, 26), P(22, 35), P(23, 44)]],
        eq: eqFor(/dumbbell/i.test(eq) ? eq : 'kettlebell', 37, 16) };
    },
    crunch: function () { // on the back, knees bent, shoulders curled up
      return { head: P(9, 29), torso: [P(13, 33), P(24, 40)], arms: [[P(13, 33), P(20, 32), P(27, 31)]], legs: [[P(24, 40), P(32, 30), P(38, 41)]], eq: [['ln', [2, 43, 46, 43], 1]] };
    },
    rollout: function () { // kneeling, reaching out over an ab wheel
      return { head: P(35, 25), torso: [P(31, 29), P(17, 33)], arms: [[P(31, 29), P(34, 34), P(38, 38)]], legs: [[P(17, 33), P(10, 40), P(3, 40)]],
        eq: [['ln', [2, 43, 46, 43], 1], ['ring', 38, 39, 3.2]] };
    },
    carry: function (eq) { // front view, a weight in each hand (carries, shrugs)
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: [[P(19, 14), P(17, 21), P(17, 28)], [P(29, 14), P(31, 21), P(31, 28)]],
        legs: FRONT_LEGS(), extra: [[P(19, 14), P(29, 14), 'torso']], eq: eqFor(/barbell/i.test(eq) ? 'dumbbell' : eq, 17, 30).concat(eqFor(/barbell/i.test(eq) ? 'dumbbell' : eq, 31, 30)) };
    },
    jump: function () { // front view, a star jump (burpees, jumping jacks, box jumps)
      return { head: P(24, 6), torso: [P(24, 12), P(24, 25)], arms: [[P(20, 13), P(15, 8), P(11, 2)], [P(28, 13), P(33, 8), P(37, 2)]],
        legs: [[P(22, 25), P(17, 33), P(13, 41)], [P(26, 25), P(31, 33), P(35, 41)]], extra: [[P(20, 13), P(28, 13), 'torso']], eq: [['ln', [6, 45, 42, 45], 1]] };
    },
    thruster: function (eq) { // a squat driving the weight overhead
      return { head: P(26, 10), torso: [P(24, 16), P(18, 30)], arms: [[P(24, 16), P(27, 9), P(28, 3)]], legs: [[P(18, 30), P(29, 32), P(27, 44)]], eq: eqFor(eq, 28, 3) };
    },
    walk: function () {
      return { head: P(24, 6), torso: [P(24, 12), P(24, 26)], arms: [[P(24, 12), P(27, 19), P(29, 25)], [P(24, 12), P(21, 19), P(19, 25)]],
        legs: [[P(24, 26), P(28, 35), P(31, 44)], [P(24, 26), P(21, 35), P(17, 44)]] };
    },
    benchFlat: function (eq) {
      return { head: P(7, 24), torso: [P(12, 26), P(26, 26)], arms: [[P(12, 26), P(14, 19), P(13, 11)]], legs: [[P(26, 26), P(35, 24), P(37, 40)]],
        eq: [['pad', 6, 28, 30, 3], ['ln', [10, 31, 10, 40], 1.5], ['ln', [32, 31, 32, 40], 1.5]].concat(eqFor(eq, 13, 9)) };
    },
    benchIncline: function (eq) {
      return { head: P(10, 14), torso: [P(14, 19), P(26, 30)], arms: [[P(14, 19), P(20, 15), P(18, 7)]], legs: [[P(26, 30), P(35, 28), P(37, 42)]],
        eq: [['ln', [9, 19, 25, 33], 3.2, 'pad'], ['pad', 24, 32, 10, 3], ['ln', [29, 35, 29, 42], 1.5]].concat(eqFor(eq, 18, 5)) };
    },
    benchDecline: function (eq) {
      return { head: P(8, 34), torso: [P(12, 31), P(26, 23)], arms: [[P(12, 31), P(17, 25), P(16, 17)]], legs: [[P(26, 23), P(34, 27), P(36, 34)]],
        eq: [['ln', [8, 35, 28, 24], 3.2, 'pad'], ['ln', [18, 30, 18, 42], 1.5], ['pad', 34, 34, 5, 3]].concat(eqFor(eq, 16, 15)) };
    },
    skull: function (eq) {
      return { head: P(7, 24), torso: [P(12, 26), P(26, 26)], arms: [[P(12, 26), P(13, 15), P(6, 17)]], legs: [[P(26, 26), P(35, 24), P(37, 40)]],
        eq: [['pad', 6, 28, 30, 3], ['ln', [10, 31, 10, 40], 1.5], ['ln', [32, 31, 32, 40], 1.5]].concat(eqFor(eq, 5, 15)) };
    },
    inclineRow: function (eq) {
      return { head: P(14, 15), torso: [P(18, 20), P(31, 30)], arms: [[P(18, 20), P(18, 28), P(18, 35)]], legs: [[P(31, 30), P(35, 37), P(38, 44)]],
        eq: [['ln', [14, 24, 32, 35], 3.2, 'pad'], ['ln', [24, 28, 24, 44], 1.5]].concat(eqFor(eq, 18, 37)) };
    },
    pressOverhead: function (eq) { // front view, seated
      var e = eqFor(eq, 15, 2).concat(eqFor(eq, 33, 2));
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: [[P(19, 14), P(14, 13), P(15, 4)], [P(29, 14), P(34, 13), P(33, 4)]],
        legs: [[P(21, 27), P(19, 35), P(19, 44)], [P(27, 27), P(29, 35), P(29, 44)]], extra: [[P(19, 14), P(29, 14), 'torso']],
        eq: [['pad', 15, 28, 18, 3]].concat(e) };
    },
    lateral: function (eq, seated) { // front view, arms out to the side
      var legs = seated ? [[P(21, 27), P(19, 35), P(19, 44)], [P(27, 27), P(29, 35), P(29, 44)]] : [[P(22, 27), P(21, 35), P(21, 44)], [P(26, 27), P(27, 35), P(27, 44)]];
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: [[P(19, 14), P(12, 14), P(5, 15)], [P(29, 14), P(36, 14), P(43, 15)]], legs: legs,
        extra: [[P(19, 14), P(29, 14), 'torso']], eq: (seated ? [['pad', 15, 28, 18, 3]] : []).concat(/machine/i.test(eq) ? [['pad', 9, 11, 6, 3], ['pad', 33, 11, 6, 3]] : eqFor(eq, 5, 15).concat(eqFor(eq, 43, 15))) };
    },
    frontRaise: function (eq) {
      return { head: P(23, 6), torso: [P(23, 12), P(23, 26)], arms: [[P(23, 12), P(30, 12), P(37, 12)]], legs: [[P(23, 26), P(23, 35), P(23, 44)]], eq: eqFor(eq, 39, 12) };
    },
    fly: function (eq, reverse) { // front view, seated, arms wide
      var arms = reverse ? [[P(19, 14), P(12, 14), P(5, 14)], [P(29, 14), P(36, 14), P(43, 14)]] : [[P(19, 14), P(11, 14), P(11, 6)], [P(29, 14), P(37, 14), P(37, 6)]];
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: arms, legs: [[P(21, 27), P(19, 35), P(19, 44)], [P(27, 27), P(29, 35), P(29, 44)]],
        extra: [[P(19, 14), P(29, 14), 'torso']], eq: [['pad', 15, 28, 18, 3]].concat(reverse ? [['pad', 3, 11, 4, 6], ['pad', 41, 11, 4, 6]] : [['pad', 9, 4, 4, 12], ['pad', 35, 4, 4, 12]]) };
    },
    curl: function (eq, cable) {
      var hand = P(31, 14);
      return { head: P(23, 6), torso: [P(23, 12), P(23, 26)], arms: [[P(23, 12), P(24, 20), hand]], legs: [[P(23, 26), P(23, 35), P(23, 44)]],
        eq: (cable ? cableTo(31, 14, 33, 43) : []).concat(eqFor(cable ? 'grip' : eq, hand[0], hand[1])) };
    },
    wristCurl: function (eq) { // seated, forearm on thigh
      return { head: P(16, 9), torso: [P(16, 15), P(16, 29)], arms: [[P(16, 15), P(21, 22), P(31, 25)]], legs: [[P(16, 29), P(28, 29), P(28, 42)]],
        eq: [['pad', 10, 30, 12, 3]].concat(eqFor(eq, 33, 26)) };
    },
    preacher: function (eq) {
      return { head: P(17, 7), torso: [P(18, 13), P(17, 28)], arms: [[P(18, 13), P(28, 22), P(31, 13)]], legs: [[P(17, 28), P(27, 29), P(27, 42)]],
        eq: [['ln', [22, 17, 32, 27], 3, 'pad'], ['ln', [30, 27, 30, 42], 1.5], ['pad', 12, 29, 10, 3]].concat(eqFor(eq, 31, 11)) };
    },
    pushdown: function (eq, seated) {
      if (seated) return { head: P(17, 7), torso: [P(18, 13), P(17, 28)], arms: [[P(18, 13), P(19, 21), P(28, 25)]], legs: [[P(17, 28), P(27, 29), P(27, 42)]],
        eq: [['pad', 12, 29, 10, 3], ['ln', [12, 8, 12, 29], 2, 'pad'], ['pad', 27, 22, 4, 5]] };
      return { head: P(22, 6), torso: [P(22, 12), P(23, 26)], arms: [[P(22, 12), P(23, 20), P(30, 25)]], legs: [[P(23, 26), P(23, 35), P(23, 44)]],
        eq: cableTo(30, 25, 33, 2).concat([['grip', 30, 25]]) };
    },
    dip: function () {
      return { head: P(26, 8), torso: [P(25, 14), P(22, 28)], arms: [[P(25, 14), P(19, 19), P(25, 24)]], legs: [[P(22, 28), P(21, 36), P(27, 40)]],
        eq: [['ln', [16, 24, 36, 24], 2], ['ln', [33, 24, 33, 44], 1.5]] };
    },
    hangingRaise: function (eq, straight) { // on parallel bars, forearms on the bars
      return { head: P(21, 6), torso: [P(21, 12), P(21, 26)], arms: [[P(21, 12), P(21, 19), P(29, 19)]], legs: [straight ? [P(21, 26), P(30, 26), P(39, 25)] : [P(21, 26), P(30, 25), P(30, 34)]],
        extra: [], eq: [['ln', [16, 21, 34, 21], 2], ['ln', [32, 21, 32, 44], 1.5]] };
    },
    pulldown: function (eq, single) { // front view, seated, pulling a bar down
      var arms = [[P(19, 14), P(13, 9), P(12, 3)], single ? [P(29, 14), P(30, 20), P(30, 26)] : [P(29, 14), P(35, 9), P(36, 3)]];
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: arms, legs: [[P(21, 27), P(19, 35), P(19, 44)], [P(27, 27), P(29, 35), P(29, 44)]],
        extra: [[P(19, 14), P(29, 14), 'torso']],
        eq: [['pad', 15, 28, 18, 3]].concat(single ? cableTo(12, 3, 18, 1).concat([['grip', 12, 3]]) : [['ln', [5, 3, 43, 3], 2], ['ln', [24, 3, 24, 0], 1]]) };
    },
    hang: function () { // front view, hanging from a bar
      return { head: P(24, 10), torso: [P(24, 16), P(24, 30)], arms: [[P(20, 16), P(16, 10), P(14, 3)], [P(28, 16), P(32, 10), P(34, 3)]],
        legs: [[P(22, 30), P(22, 37), P(22, 44)], [P(26, 30), P(26, 37), P(26, 44)]], extra: [[P(20, 16), P(28, 16), 'torso']],
        eq: [['ln', [6, 3, 42, 3], 2]] };
    },
    row: function (eq, machine) { // seated, pulling towards the torso
      return { head: P(16, 12), torso: [P(16, 18), P(15, 32)], arms: [[P(16, 18), P(11, 25), P(22, 26)]], legs: [[P(15, 32), P(26, 30), P(35, 32)]],
        eq: (machine ? [['pad', 9, 33, 12, 3], ['pad', 24, 16, 3, 10]] : [['ln', [37, 26, 37, 38], 2], ['pad', 9, 33, 12, 3]]).concat(machine ? [['grip', 22, 26]] : cableTo(22, 26, 42, 26).concat([['grip', 22, 26]])) };
    },
    invertedRow: function () {
      return { head: P(32, 22), torso: [P(29, 26), P(17, 34)], arms: [[P(29, 26), P(29, 20), P(33, 15)]], legs: [[P(17, 34), P(10, 38), P(4, 42)]],
        eq: [['ln', [28, 15, 40, 15], 2], ['ln', [38, 15, 38, 44], 1.5]] };
    },
    squat: function (eq, press) {
      var arm = press ? [P(24, 16), P(29, 11), P(33, 5)] : [P(24, 16), P(28, 22), P(29, 17)];
      return { head: P(26, 10), torso: [P(24, 16), P(17, 30)], arms: [arm], legs: [[P(17, 30), P(28, 32), P(26, 44)]],
        eq: press ? [['ln', [33, 5, 6, 44], 1.6], ['grip', 33, 5]] : eqFor(eq, 30, 17) };
    },
    splitSquat: function (eq) {
      return { head: P(23, 6), torso: [P(23, 12), P(22, 27)], arms: [[P(23, 12), P(23, 19), P(23, 26)]], legs: [[P(22, 27), P(31, 31), P(31, 44)], [P(22, 27), P(16, 37), P(8, 33)]],
        eq: [['pad', 2, 34, 11, 3], ['ln', [7, 37, 7, 44], 1.5]].concat(/dumbbell/i.test(eq) ? eqFor(eq, 23, 28) : []) };
    },
    hinge: function (eq) {
      return { head: P(34, 16), torso: [P(30, 19), P(16, 27)], arms: [[P(30, 19), P(30, 26), P(30, 34)]], legs: [[P(16, 27), P(21, 36), P(17, 44)]], eq: eqFor(eq, 30, 36) };
    },
    backExt: function () {
      return { head: P(39, 12), torso: [P(35, 17), P(22, 28)], arms: [[P(35, 17), P(31, 21), P(35, 22)]], legs: [[P(22, 28), P(14, 34), P(7, 40)]],
        eq: [['ln', [16, 34, 26, 27], 4, 'pad'], ['ln', [22, 32, 22, 44], 1.5], ['ln', [6, 43, 9, 39], 2.4, 'pad']] };
    },
    legPress: function () {
      return { head: P(6, 19), torso: [P(9, 24), P(16, 36)], arms: [[P(9, 24), P(12, 31), P(17, 34)]], legs: [[P(16, 36), P(22, 25), P(32, 23)]],
        eq: [['ln', [4, 21, 14, 40], 3, 'pad'], ['ln', [14, 40, 24, 40], 3, 'pad'], ['ln', [31, 14, 36, 30], 2.5]] };
    },
    legExt: function () {
      return { head: P(16, 8), torso: [P(16, 14), P(16, 28)], arms: [[P(16, 14), P(17, 22), P(21, 28)]], legs: [[P(16, 28), P(27, 29), P(37, 25)]],
        eq: [['pad', 11, 30, 18, 3], ['ln', [11, 10, 11, 30], 2.6, 'pad'], ['ln', [20, 33, 20, 44], 1.5], ['pad', 34, 25, 4, 6]] };
    },
    legCurlSeated: function () {
      return { head: P(16, 8), torso: [P(16, 14), P(16, 28)], arms: [[P(16, 14), P(17, 22), P(21, 28)]], legs: [[P(16, 28), P(28, 28), P(25, 40)]],
        eq: [['pad', 11, 30, 18, 3], ['ln', [11, 10, 11, 30], 2.6, 'pad'], ['pad', 22, 23, 9, 3], ['pad', 25, 39, 6, 4]] };
    },
    legCurlLying: function () {
      return { head: P(6, 26), torso: [P(11, 29), P(25, 29)], arms: [[P(11, 29), P(9, 34), P(5, 33)]], legs: [[P(25, 29), P(34, 29), P(31, 19)]],
        eq: [['pad', 6, 31, 32, 3], ['ln', [12, 34, 12, 44], 1.5], ['ln', [32, 34, 32, 44], 1.5], ['pad', 29, 14, 6, 4]] };
    },
    hipMachine: function (eq, inward) { // front view seated, knees out (abduction) or in (adduction)
      var kx = inward ? 2 : 8, px = inward ? 3 : -3; // pads inside the knees (adduction) or outside (abduction)
      return { head: P(24, 7), torso: [P(24, 13), P(24, 27)], arms: [[P(19, 14), P(17, 21), P(18, 27)], [P(29, 14), P(31, 21), P(30, 27)]],
        legs: [[P(21, 27), P(24 - 3 - kx, 34), P(24 - 3 - kx, 44)], [P(27, 27), P(27 + kx, 34), P(27 + kx, 44)]], extra: [[P(19, 14), P(29, 14), 'torso']],
        eq: [['pad', 15, 28, 18, 3], ['pad', 24 - 3 - kx + px - 1.5, 30, 3, 8], ['pad', 27 + kx - px - 1.5, 30, 3, 8], ['arrow', inward ? 'in' : 'out']] };
    },
    calfSeated: function () {
      return { head: P(14, 8), torso: [P(14, 14), P(14, 28)], arms: [[P(14, 14), P(19, 21), P(26, 25)]], legs: [[P(14, 28), P(28, 28), P(28, 39)]],
        extra: [[P(28, 39), P(35, 41), 'shin']], eq: [['pad', 8, 30, 14, 3], ['pad', 23, 24, 10, 3], ['pad', 30, 42, 8, 2]] };
    },
    plank: function () {
      return { head: P(38, 29), torso: [P(33, 32), P(19, 33)], arms: [[P(33, 32), P(33, 40), P(40, 40)]], legs: [[P(19, 33), P(12, 35), P(5, 38)]], eq: [['ln', [2, 41, 46, 41], 1]] };
    },
    landmine: function () {
      return { head: P(20, 6), torso: [P(20, 12), P(20, 26)], arms: [[P(20, 12), P(26, 15), P(31, 17)]], legs: [[P(20, 26), P(18, 35), P(16, 44)], [P(20, 26), P(23, 35), P(25, 44)]],
        eq: [['ln', [31, 17, 46, 44], 1.6], ['grip', 31, 17]] };
    },
    bike: function (eq, spin) {
      return { head: P(31, 8), torso: [P(28, 13), P(17, 22)], arms: [[P(28, 13), P(32, 17), P(36, 19)]], legs: [[P(17, 22), P(25, 28), P(22, 36)]],
        eq: (spin ? [['ring', 34, 36, 6]] : [['ring', 9, 37, 6.5], ['ring', 38, 37, 6.5]]).concat([['ln', [17, 24, 22, 36, 36, 20], 1.5], ['ln', [22, 36, spin ? 34 : 38, spin ? 36 : 37], 1.5]]) };
    },
    rower: function () {
      return { head: P(12, 18), torso: [P(13, 24), P(15, 37)], arms: [[P(13, 24), P(10, 31), P(22, 31)]], legs: [[P(15, 37), P(25, 29), P(32, 37)]],
        eq: [['ln', [4, 40, 44, 40], 2], ['ring', 41, 33, 4], ['ln', [22, 31, 38, 32], 1]] };
    },
    run: function () {
      return { head: P(25, 6), torso: [P(24, 12), P(22, 26)], arms: [[P(24, 12), P(29, 18), P(33, 14)], [P(24, 12), P(19, 18), P(16, 23)]],
        legs: [[P(22, 26), P(29, 31), P(27, 39)], [P(22, 26), P(18, 33), P(11, 35)]], eq: [['ln', [4, 41, 40, 41], 2.4, 'pad'], ['ln', [40, 41, 42, 22], 1.5]] };
    },
    stairs: function () {
      return { head: P(23, 6), torso: [P(23, 12), P(22, 26)], arms: [[P(23, 12), P(28, 18), P(32, 20)]], legs: [[P(22, 26), P(29, 29), P(29, 36)], [P(22, 26), P(20, 35), P(18, 43)]],
        eq: [['ln', [10, 44, 22, 44, 22, 37, 34, 37, 34, 30, 44, 30], 1.5]] };
    },
    stretch: function () {
      return { head: P(31, 24), torso: [P(27, 27), P(13, 38)], arms: [[P(27, 27), P(34, 33), P(40, 37)]], legs: [[P(13, 38), P(26, 39), P(40, 39)]], eq: [['ln', [4, 41, 46, 41], 1]] };
    }
  };
  // exercise name -> pose; first match wins
  var POSE_RULES = [
    // I-124 (21 Dec): face pulls and upright rows before the row rules, push-ups after pushdowns
    [/face ?pull/i, 'facePull'], [/upright row/i, 'uprightRow'], [/hip thrust/i, 'hipThrust'], [/glute bridge|hip bridge/i, 'bridge'],
    [/farmer|carry|suitcase|shrug/i, 'carry'], [/thruster/i, 'thruster'],
    [/skull/i, 'skull'], [/decline.*press/i, 'benchDecline'], [/incline.*press/i, 'benchIncline'], [/chest supported|incline row/i, 'inclineRow'],
    [/bench press|around the world|floor press/i, 'benchFlat'], [/reverse fly|rear delt/i, 'flyRev'], [/fly|butterfly|pec deck/i, 'fly'],
    [/landmine.*press/i, 'squatPress'], [/landmine/i, 'landmine'], [/shoulder press|overhead press|military/i, 'pressOverhead'],
    [/seated lateral/i, 'lateralSeated'], [/lateral raise/i, 'lateral'], [/front raise/i, 'frontRaise'],
    [/wrist curl/i, 'wristCurl'], [/preacher/i, 'preacher'], [/leg curl/i, 'legCurl'], [/curl/i, 'curl'],
    [/pushdown|push down/i, 'pushdown'], [/pike push|handstand push/i, 'pike'], [/push[ -]?up|press[ -]?up/i, 'pushUp'], [/triceps extension|tricep extension/i, 'pushdownSeated'], [/dip/i, 'dip'],
    [/knee raise/i, 'kneeRaise'], [/leg raise/i, 'legRaise'], [/lat pulldown|pulldown|pull down/i, 'pulldown'], [/pull ?up|chin ?up|dead hang/i, 'hang'],
    [/inverted row/i, 'invertedRow'], [/row(ing)? machine|rower/i, 'rower'], [/seated row|low row|machine row/i, 'rowMachine'], [/row/i, 'row'],
    [/ab wheel|roll ?out/i, 'rollout'], [/crunch|sit[ -]?up|russian twist|v[ -]?up|dead bug/i, 'crunch'], [/swing/i, 'swing'],
    [/burpee|jumping jack|star jump|box jump/i, 'jump'], [/power clean|hang clean|clean and|snatch/i, 'hinge'],
    [/bulgarian|split squat|lunge/i, 'splitSquat'], [/squat/i, 'squat'], [/romanian|deadlift|rdl|good morning/i, 'hinge'],
    [/back extension|hyperextension|superman/i, 'backExt'], [/leg press/i, 'legPress'], [/leg extension/i, 'legExt'],
    [/abduction/i, 'hipOut'], [/adduction/i, 'hipIn'], [/calf/i, 'calfSeated'], [/plank|mountain climber/i, 'plank'],
    [/spinning|spin bike/i, 'spin'], [/cycling|bike/i, 'bike'], [/treadmill|running|run/i, 'run'], [/stair/i, 'stairs'], [/stretch/i, 'stretch'],
    [/walk|hike|hiking|elliptical|ruck/i, 'walk']
  ];
  // nothing matched: the flex figure, or a walker for cardio (I-124)
  function poseFor(name, equip, muscle) {
    var id = muscle === 'Cardio' ? 'walk' : 'flex';
    for (var i = 0; i < POSE_RULES.length; i++) if (POSE_RULES[i][0].test(name)) { id = POSE_RULES[i][1]; break; }
    var eq = equip || name;
    switch (id) {
      case 'flyRev': return POSES.fly(eq, true);
      case 'lateralSeated': return POSES.lateral(eq, true);
      case 'pushdownSeated': return POSES.pushdown(eq, true);
      case 'kneeRaise': return POSES.hangingRaise(eq, false);
      case 'legRaise': return POSES.hangingRaise(eq, true);
      case 'rowMachine': return POSES.row(eq, true);
      case 'squatPress': return POSES.squat(eq, true);
      case 'legCurl': return /lying/i.test(name) ? POSES.legCurlLying() : POSES.legCurlSeated();
      case 'hipOut': return POSES.hipMachine(eq, false);
      case 'hipIn': return POSES.hipMachine(eq, true);
      case 'spin': return POSES.bike(eq, true);
      case 'curl': return POSES.curl(eq, /cable/i.test(name));
      default: return POSES[id](eq);
    }
  }
  function exIcon(ex, size) {
    var px = size || 28;
    var pose = poseFor(ex.name, ex.equip, ex.muscle), part = PART_OF[ex.muscle] || null;
    var svg = s('svg', { cls: 'ex-icon', width: px, height: px, viewBox: '0 0 48 48', 'aria-hidden': 'true', focusable: 'false' });
    var hot = function (p) { return part === 'all' || part === p || (part === 'legs' && (p === 'thigh' || p === 'shin')); };
    var col = function (p) { return hot(p) ? 'var(--good)' : 'var(--icon-fig)'; };
    var seg = function (a, b, p, w) { svg.appendChild(s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: col(p), 'stroke-width': w, 'stroke-linecap': 'round' })); };
    // equipment behind the figure
    (pose.eq || []).forEach(function (q) {
      var k = q[0];
      if (k === 'pad') { if (typeof q[1] === 'number' && q.length === 5) svg.appendChild(s('rect', { x: q[1], y: q[2], width: q[3], height: q[4], rx: 1.2, fill: 'var(--icon-eq)' })); }
      if (k === 'ln') {
        var pts = q[1], d = 'M' + pts[0] + ',' + pts[1];
        for (var i = 2; i < pts.length; i += 2) d += 'L' + pts[i] + ',' + pts[i + 1];
        var isPad = q[3] === 'pad';
        svg.appendChild(s('path', { d: d, fill: 'none', stroke: isPad ? 'var(--icon-eq)' : 'var(--icon-eq-line)', 'stroke-width': q[2], 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
      if (k === 'ring') svg.appendChild(s('circle', { cx: q[1], cy: q[2], r: q[3], fill: 'none', stroke: 'var(--icon-eq-line)', 'stroke-width': 1.5 }));
      if (k === 'pulley') svg.appendChild(s('circle', { cx: q[1], cy: q[2], r: 1.6, fill: 'var(--icon-eq-line)' }));
      if (k === 'arrow') {
        var dir = q[1] === 'in' ? 1 : -1;
        [[8, 36], [40, 36]].forEach(function (c, j) {
          var sx = j ? -dir : dir, x = c[0], y = c[1];
          svg.appendChild(s('path', { d: 'M' + (x - 2 * sx) + ',' + (y - 3) + 'L' + (x + 1.5 * sx) + ',' + y + 'L' + (x - 2 * sx) + ',' + (y + 3), fill: 'none', stroke: 'var(--icon-eq-line)', 'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        });
      }
    });
    // figure: legs, torso, arms, head
    (pose.legs || []).forEach(function (l) { seg(l[0], l[1], 'thigh', 4.2); seg(l[1], l[2], 'shin', 3.6); });
    seg(pose.torso[0], pose.torso[1], 'torso', 5);
    (pose.extra || []).forEach(function (x) { seg(x[0], x[1], x[2], x[2] === 'torso' ? 4 : 3.4); });
    (pose.arms || []).forEach(function (a) { seg(a[0], a[1], 'upper', 3.4); seg(a[1], a[2], 'fore', 3); });
    svg.appendChild(s('circle', { cx: pose.head[0], cy: pose.head[1], r: 3.8, fill: part === 'all' ? 'var(--good)' : 'var(--icon-fig)' }));
    // what's held, in front of the hand
    (pose.eq || []).forEach(function (q) {
      if (q[0] === 'plate') svg.appendChild(s('circle', { cx: q[1], cy: q[2], r: 4.6, fill: 'var(--icon-eq)', stroke: 'var(--icon-eq-line)', 'stroke-width': 1.2 }));
      if (q[0] === 'db') svg.appendChild(s('rect', { x: q[1] - 3.6, y: q[2] - 2.2, width: 7.2, height: 4.4, rx: 1.4, fill: 'var(--icon-eq-line)' }));
      if (q[0] === 'kb') {  // kettlebell: a round bell under a handle
        svg.appendChild(s('circle', { cx: q[1], cy: q[2] + 2.6, r: 3.6, fill: 'var(--icon-eq-line)' }));
        svg.appendChild(s('circle', { cx: q[1], cy: q[2] - 1, r: 2, fill: 'none', stroke: 'var(--icon-eq-line)', 'stroke-width': 1.2 }));
      }
      if (q[0] === 'grip') svg.appendChild(s('circle', { cx: q[1], cy: q[2], r: 1.8, fill: 'var(--icon-eq-line)' }));
      if (q[0] === 'dot') svg.appendChild(s('circle', { cx: q[1], cy: q[2], r: 2.6, fill: 'var(--icon-eq-line)' }));
    });
    return svg;
  }

  // ======================================================================== shell
  var els = {};
  var VIEWS = [
    { id: 'overview', label: 'Overview', q: 'All four questions at a glance', icon: 'overview' },
    { id: 'strength', label: 'Strength', q: 'Am I getting stronger?', icon: 'strength' },
    { id: 'consistency', label: 'Consistency', q: 'Am I consistent? When do I train?', icon: 'consistency' },
    { id: 'balance', label: 'Balance', q: 'Is my training balanced?', icon: 'balance' },
    { id: 'effort', label: 'Effort', q: 'How hard am I working?', icon: 'effort' },
    { id: 'flow', label: 'Flow', q: 'Do I train in a set order?', icon: 'flow' }
  ];
  // 24 x 24 line icons for the view tabs (own drawings, stroke = currentColor)
  var TAB_ICONS = {
    overview: ['M3.5 3.5h7v8h-7z', 'M13.5 3.5h7v4h-7z', 'M13.5 10.5h7v10h-7z', 'M3.5 14.5h7v6h-7z'],
    strength: ['M7 12h10', 'M4.5 7.5h2.5v9h-2.5z', 'M17 7.5h2.5v9h-2.5z', 'M2 10v4', 'M22 10v4'],
    consistency: ['M3.5 5.5h17v15h-17z', 'M3.5 10h17', 'M8 3v4', 'M16 3v4', 'M8.5 15l2.5 2.5 4.5-4.5'],
    balance: ['M12 4v16', 'M7.5 20h9', 'M5 7h14', 'M5 7l-3 6.5h6z', 'M19 7l-3 6.5h6z'],
    flow: ['M4 4.5v5', 'M4 14.5v5', 'M20 4.5v4', 'M20 12.5v7', 'M4 7c8 0 8 9 16 9', 'M4 17c8 0 8-10.5 16-10.5'],
    effort: ['M12 3c.6 3.2 5.5 5.4 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.4 2.6-5.6.2 1.8 1 3 2.2 3.6-.3-3.2.2-6.1.7-8.5z']
  };
  function themeIcon(which) {
    var svg = s('svg', { width: 20, height: 20, viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    if (which === 'dark') svg.appendChild(s('path', { d: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z' }));
    else {
      svg.appendChild(s('circle', { cx: 12, cy: 12, r: 4 }));
      ['M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4']
        .forEach(function (d) { svg.appendChild(s('path', { d: d })); });
    }
    return svg;
  }
  // "Tune" sliders: the Settings button
  function settingsIcon() {
    var svg = s('svg', { width: 24, height: 24, viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
    [['M4 6h9', 'M19 6h1', 16, 6], ['M4 12h3', 'M13 12h7', 10, 12], ['M4 18h11', 'M20 18h0', 17.5, 18]].forEach(function (r) {
      svg.appendChild(s('path', { d: r[0] })); svg.appendChild(s('path', { d: r[1] }));
      svg.appendChild(s('circle', { cx: r[2], cy: r[3], r: 2.4 }));
    });
    return svg;
  }
  function tabIcon(name) {
    var svg = s('svg', { width: 20, height: 20, viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    TAB_ICONS[name].forEach(function (d) { svg.appendChild(s('path', { d: d })); });
    return svg;
  }

  // SetScape's mark: one end of a barbell whose plates rise like a bar chart. Same drawing as brand/mark.svg;
  // colours come from brand.css (--brand-tile, --brand-ridge, --brand-plate).
  function brandMark() {
    var svg = s('svg', { cls: 'mark', viewBox: '0 0 48 48', 'aria-hidden': 'true' });
    svg.appendChild(s('rect', { cls: 'bm-tile', width: 48, height: 48, rx: 13 }));
    // a barbell sleeve seen side-on: the bar, plates rising left to right (a bar chart), the top plate in peach, then the collar
    svg.appendChild(s('rect', { cls: 'bm-ridge', x: 3, y: 22.5, width: 42, height: 3, rx: 1.5 }));
    [[7, 10], [13, 18], [19, 26], [25, 34]].forEach(function (p, i) {
      svg.appendChild(s('rect', { cls: i === 3 ? 'bm-plate' : 'bm-ridge', x: p[0], y: 24 - p[1] / 2, width: 5, height: p[1], rx: 2 }));
    });
    svg.appendChild(s('rect', { cls: 'bm-ridge', x: 31, y: 20, width: 3, height: 8, rx: 1 }));
    return svg;
  }

  function scrollEdges(el) {
    el.classList.toggle('more-l', el.scrollLeft > 4);
    el.classList.toggle('more-r', el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }
  function navEdges() {
    els.nav.classList.toggle('more-l', els.nav.scrollLeft > 4);
    els.nav.classList.toggle('more-r', els.nav.scrollLeft + els.nav.clientWidth < els.nav.scrollWidth - 4);
  }
  function buildShell() {
    document.documentElement.setAttribute('data-theme', state.theme);
    root.textContent = '';
    els.nav = h('nav', { cls: 'tabs more-r', role: 'tablist', 'aria-label': 'Views' });
    // phones: the strip scrolls sideways; a fade on the right edge says so until the last tab is in view
    // and on the left once it has scrolled
    els.nav.addEventListener('scroll', navEdges, { passive: true });
    // I-106: once the tabs scroll out of sight, a slim copy of them stays fixed at the top (labels only), so any
    // page can be switched from anywhere on a long one. Fixed, not sticky: a sticky strip that shrank as it stuck
    // would shift the page under it. While it shows, --stick-top holds its height, so the tables' sticky header
    // rows stop just below it rather than under it.
    els.mini = h('nav', { cls: 'mini-tabs', 'aria-label': 'Views (shortcut)', hidden: true });
    els.miniRow = h('div', { cls: 'mt-row' });
    els.mini.appendChild(els.miniRow);
    var miniShow = function (show) {
      if (show === !els.mini.hidden) return;
      els.mini.hidden = !show;
      document.documentElement.style.setProperty('--stick-top', show ? els.mini.offsetHeight + 'px' : '0px');
      if (show) centerMini();  // it was hidden, so it had no width to scroll when it was built
    };
    if (window.IntersectionObserver) new IntersectionObserver(function (es) {
      var e = es[0]; miniShow(!e.isIntersecting && e.boundingClientRect.top < 0);
    }).observe(els.nav);
    els.theme = h('button', { cls: 'theme-btn', type: 'button', onclick: function () {
      var c = {}; for (var k in CFG) c[k] = CFG[k];
      c.theme = state.theme === 'dark' ? 'light' : 'dark';
      if (SS) SS.save(c);
      CFG = c;
      applyTheme();
      render();
    } });
    // Filters: always on show, above the tabs, because they frame every number below them.
    els.custom = h('span', { cls: 'custom' });
    els.period = h('div', { cls: 'period', 'aria-live': 'polite' });
    els.filters = h('section', { cls: 'filters collapsed', 'aria-label': 'Filters' }, [
      els.period
    ]);
    // the filters: two chips, range and focus, each opening its own menu (owner, 20 Dec; it was a panel of
    // buttons behind a one-line summary)
    els.fsum = h('div', { cls: 'fsum' });
    els.filters.insertBefore(els.fsum, els.filters.firstChild);
    // Header (Dec 2026): a mark, the title (plus the focus when one is picked) and one line saying what the app
    // covers. "Since Aug 2025" left the title because it read as the period of every KPI; the line now says
    // which figures are all-time instead.
    els.sub = h('p', { cls: 'sub' });
    // SetScape (17 Dec 2026): a brand bar (mark + "SetScape for Hevy" | theme button), then the title and the
    // line under it. Layout in brand.css. "for Hevy" stays in the name: an independent add-on (terms §11).
    // Demo mode (META.demo, set by js/setscape.js): a "Sample data" chip by the name, so no screen or
    // screenshot of made-up workouts can pass for a real person's. The chip opens a menu to switch to
    // another sample lifter or leave the demo (I-40, demoMenu).
    var hdr = h('header', { cls: 'hdr' }, [
      h('div', { cls: 'brand' }, [brandMark(), h('span', { cls: 'wordmark' }, ['SetScape', h('span', { cls: 'for', text: ' for Hevy' })]),
        META.demo ? demoMenu() : null]),
      h('div', { cls: 'hdr-acts' }, [SS ? h('button', { cls: 'theme-btn set-btn', type: 'button', 'aria-label': 'Settings', title: 'Settings: weekly target, comparison period, week start',
        onclick: function () { openSettings(); } }, settingsIcon()) : null, els.theme]),
      h('h1', { cls: 'title' }, ['Your training, week by week', els.titleCont = h('span', { cls: 'cont' })]),
      els.sub
    ]);
    els.kpis = h('section', { cls: 'kpis', 'aria-label': 'Key metrics' });
    els.kpiNote = h('div', { cls: 'kpi-note' });
    // phones: the tiles are one row that swipes sideways, so it fades on whichever edge has more tiles past it, as the tabs do
    els.kpis.addEventListener('scroll', function () { scrollEdges(els.kpis); }, { passive: true });
    // and re-checks whenever the row is laid out or resized (on the first render it isn't laid out yet)
    if (window.ResizeObserver) new ResizeObserver(function () { scrollEdges(els.kpis); }).observe(els.kpis);
    else window.addEventListener('resize', function () { scrollEdges(els.kpis); });
    els.takeaway = h('p', { cls: 'takeaway', 'aria-live': 'polite', id: 'takeaway' });
    // on a phone the takeaway folds to its first lines (owner, 18 Dec: the charts start sooner); this opens it
    els.tkMore = h('button', { cls: 'linkbtn tk-more', type: 'button', 'aria-controls': 'takeaway', hidden: true, onclick: function () { state.tkOpen = !state.tkOpen; foldTakeaway(); } });
    els.view = h('main', { cls: 'view' });
    els.foot = h('footer', { cls: 'foot' });
    els.overlay = h('div', { cls: 'overlay', hidden: true, onclick: function (ev) { if (ev.target === els.overlay) closeDetail(); } });
    append(root, [hdr, els.filters, els.nav, els.kpis, els.kpiNote, els.takeaway, els.tkMore, els.view, els.foot]);
    document.body.appendChild(els.overlay);
    document.body.appendChild(els.mini);
    document.body.appendChild(tip);
    // Back to top (owner, 20 Dec): a small floating button, bottom right, shown only once the page is scrolled
    // about a screen and a half, so short pages never have it over their charts. From the keyboard it also moves
    // focus to the selected tab, so the next Tab press carries on from the top.
    var toTop = h('button', { cls: 'to-top', type: 'button', 'aria-label': 'Back to top', title: 'Back to top', tabindex: '-1' });
    toTop.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5l-7 7m7-7l7 7M12 5v14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    toTop.addEventListener('click', function (ev) {
      var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
      if (!ev.detail) { var tab = els.nav.querySelector('[aria-selected="true"]'); if (tab) tab.focus({ preventScroll: true }); }
    });
    document.body.appendChild(toTop);
    var topShown = false;
    var topCheck = function () {
      var show = window.scrollY > window.innerHeight * 1.5;
      if (show === topShown) return;
      topShown = show; toTop.classList.toggle('show', show); toTop.tabIndex = show ? 0 : -1;
    };
    window.addEventListener('scroll', topCheck, { passive: true });
    window.addEventListener('resize', topCheck);
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { closeDetail(); hideTip(); } });
    document.addEventListener('touchstart', function (ev) { if (!tip.hidden && !ev.target.closest('[tabindex]')) hideTip(); }, { passive: true });
    // Re-render only when the width changes. On phones, scrolling shows and hides the browser's
    // toolbar, which fires resize with a new height only; re-rendering then reset the scroll.
    var rt, lastW = window.innerWidth;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { if (window.innerWidth === lastW) return; lastW = window.innerWidth; render(); }, 150);
    });
  }

  // "More ▾" at the end of the range row: an M3 menu of the ranges without a button of their own. When one of
  // them is picked, the button shows it ("8 wks ▾") and reads as selected.
  // A chip that opens its own menu (owner, 20 Dec: the filter chips opened the whole filter panel, which read as
  // clunky). items: [{ text, sub, checked, pick }]; foot: an optional line under the list. Arrows move through the items; Escape and Tab close it.
  function chipMenu(cls, label, kids, items, foot) {
    var wrap = h('span', { cls: 'more-wrap' });
    var btn = h('button', { cls: 'fchip ' + cls, type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label }, kids.concat([h('span', { cls: 'fc-car', 'aria-hidden': 'true', text: '▾' })]));
    var mis = items.map(function (it) {
      return h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(!!it.checked), cls: 'mi' },
        [h('span', { cls: 'mi-t', text: it.text }), it.sub ? h('span', { cls: 'mi-s', text: it.sub }) : null]);
    });
    mis.forEach(function (b, i) { b.addEventListener('click', function () { close(); items[i].pick(); }); });
    var menu = h('div', { cls: 'range-menu fmenu', role: 'menu', 'aria-label': label, hidden: true }, mis.concat(foot ? [h('div', { cls: 'mi-foot', text: foot })] : []));
    function close(refocus) {
      menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      if (refocus) btn.focus();
    }
    function outside(ev) { if (!wrap.contains(ev.target)) close(); }
    btn.addEventListener('click', function () {
      if (!menu.hidden) return close();
      menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
      // keep it on screen: shift it left only as far as it needs, never past the page's left edge
      var vw = document.documentElement.clientWidth, bl = btn.getBoundingClientRect().left;
      menu.style.left = Math.min(0, Math.max(8 - bl, vw - 8 - bl - menu.offsetWidth)) + 'px';
      document.addEventListener('pointerdown', outside, true);
      (menu.querySelector('[aria-checked="true"]') || mis[0]).focus();
    });
    menu.addEventListener('keydown', function (ev) {
      var i = mis.indexOf(document.activeElement);
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); mis[(i + (ev.key === 'ArrowDown' ? 1 : mis.length - 1)) % mis.length].focus(); }
      else if (ev.key === 'Home' || ev.key === 'End') { ev.preventDefault(); mis[ev.key === 'Home' ? 0 : mis.length - 1].focus(); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); close(true); }
      else if (ev.key === 'Tab') close();
    });
    append(wrap, [btn, menu]);
    return wrap;
  }

  // The "Sample data" chip: a menu of the sample lifters (each reloads the page with ?demo=<persona>) and
  // "Leave sample data". Same keyboard behaviour as chipMenu.
  function demoMenu() {
    var D = META.demo, wrap = h('span', { cls: 'more-wrap demo-wrap' });
    var btn = h('button', { cls: 'demo-chip', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Sample data',
      title: 'Made-up workouts of a fictional lifter, not a real Hevy account. Switch lifter or leave the demo.' },
      ['Sample', h('span', { cls: 'chip-more', text: ' data' }), h('span', { cls: 'caret', 'aria-hidden': 'true', text: '▾' })]);  // I-117: phones show "Sample ▾"
    var items = (D.personas || []).map(function (p) {
      return h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(p.key === D.persona), cls: 'mi persona-mi',
        onclick: function () { if (p.key !== D.persona) location.href = p.href; else close(true); } },
        [h('span', { cls: 'p-name', text: p.name }), h('span', { cls: 'p-label', text: p.label })]);
    });
    if (D.tour && D.tour.length) items.push(h('button', { type: 'button', role: 'menuitem', cls: 'mi tour-mi', text: 'Things to look for',
      onclick: function () {
        close(true);
        // the opening beat's words describe the opening range ("these 26 weeks"), and the last beat may have
        // left it on another (Alex's ends on 12 weeks), so reopening puts the range and focus back (I-03 review)
        if (state.preset !== defaultPreset() || state.focus !== 'all') { state.preset = defaultPreset(); state.focus = 'all'; render(); }
        showTour(true);
      } }));
    items.push(h('button', { type: 'button', role: 'menuitem', cls: 'mi leave-mi', text: 'Leave sample data',
      onclick: function () { location.href = location.pathname; } }));
    var menu = h('div', { cls: 'range-menu demo-menu', role: 'menu', 'aria-label': 'Sample lifters', hidden: true },
      [h('p', { cls: 'menu-h', text: 'Switch sample lifter' })].concat(items));
    function close(refocus) {
      menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      if (refocus) btn.focus();
    }
    function outside(ev) { if (!wrap.contains(ev.target)) close(); }
    btn.addEventListener('click', function () {
      if (!menu.hidden) return close();
      menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
      menu.classList.toggle('end', btn.getBoundingClientRect().left + menu.offsetWidth > document.documentElement.clientWidth - 8);
      document.addEventListener('pointerdown', outside, true);
      (menu.querySelector('[aria-checked="true"]') || items[0]).focus();
    });
    menu.addEventListener('keydown', function (ev) {
      var i = items.indexOf(document.activeElement);
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); items[(i + (ev.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
      else if (ev.key === 'Home' || ev.key === 'End') { ev.preventDefault(); items[ev.key === 'Home' ? 0 : items.length - 1].focus(); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); close(true); }
      else if (ev.key === 'Tab') close();
    });
    append(wrap, [btn, menu]);
    return wrap;
  }

  // ======================================================================== demo tour (I-13)
  // "Things to look for": in demo mode, a bar fixed to the foot of the screen that walks through the sample
  // lifter's story one beat at a time. Each beat (META.demo.tour, written per lifter in js/demo.js) names a
  // tab, any state to set first (an exercise to open, a section to unfold) and the heading of the chart to
  // look at: Next opens the tab, scrolls that chart under the tab bar (and a table's pinned header) and outlines its heading. Every beat
  // starts from the lifter's opening range and all workouts, because its words describe that view. The first
  // beat only introduces the story and moves nothing; Close hides the bar, and the "Sample data" menu
  // brings it back. Nothing is saved: a new visit shows it again.
  var tour = { el: null, i: 0, count: null, text: null, back: null, next: null };
  function tourSteps() { return (META.demo && META.demo.tour) || []; }
  function tourTarget(find) {
    if (!find) return null;
    if (find.charAt(0) === '#') return document.getElementById(find.slice(1));
    var cands = els.view.querySelectorAll('h2, h3, .ctitle, .csub, summary');
    for (var i = 0; i < cands.length; i++) if (cands[i].textContent.replace(/\s+/g, ' ').trim().indexOf(find) === 0) return cands[i];
    return null;
  }
  function tourGo(i) {
    var steps = tourSteps(), st = steps[i];
    if (!st) return;
    if (st.view && !closeDetail()) return;  // Settings has unsaved changes and is asking: answer that first
    tour.i = i;
    if (st.view) {
      state.preset = defaultPreset(); state.focus = 'all'; state.exOpen = false;
      // and the default measures and open groups: the beats' headings and words describe those (code review, 20 Dec)
      state.strMetric = 'e1rm'; state.loadMetric = 'sets'; state.cardioMetric = 'cmin'; state.musclePin = null; state.balanceMetric = 'sets'; state.bodyView = 'level'; state.secondary = true; state.grpClosed = {};
      Object.keys(st.set || {}).forEach(function (k) { state[k] = st.set[k]; });
      if (st.set && st.set.exercise) state.exFocus = state.focus;  // or the Strength tab resets the pick (viewStrength)
      goView(st.view);
      var el = tourTarget(st.find);
      if (el) {
        var d = el.closest('details');
        if (d && !d.open) d.open = true;
        el.classList.add('tour-hit');
        var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var top = el.getBoundingClientRect().top + window.scrollY - (st.find.charAt(0) === '#' ? 120 : el.closest('table') ? 120 : 72);
        window.scrollTo({ top: Math.max(0, top), behavior: still ? 'auto' : 'smooth' });
      }
    }
    drawTour();
  }
  // The bar is built once and each beat only changes its words and buttons, so keyboard focus stays on the
  // button just pressed and screen readers announce the new beat from the live region (code review, 20 Dec).
  function buildTour() {
    var t = tour;
    t.count = h('span', { text: '' });
    t.text = h('p', { cls: 'tour-text', 'aria-live': 'polite' });
    t.back = h('button', { cls: 'tour-btn', type: 'button', text: 'Back', onclick: function () { tourGo(t.i - 1); } });
    t.next = h('button', { cls: 'tour-btn filled', type: 'button', onclick: function () {
      if (t.i < tourSteps().length - 1) tourGo(t.i + 1); else if (META.demo.connect) META.demo.connect();
    } });
    t.el = h('section', { cls: 'tour', 'aria-label': 'Things to look for in the sample data', hidden: true }, [
      h('div', { cls: 'tour-head' }, [
        h('span', { cls: 'tour-kicker' }, [h('span', { cls: 'tour-k-long', text: 'Things to look for · ' }), t.count]),  // phones show just '2 of 6'
        h('button', { cls: 'tour-x', type: 'button', 'aria-label': 'Close things to look for', title: 'Close. The Sample data menu brings it back.', text: '×', onclick: function () { showTour(false); } })
      ]),
      t.text,
      h('div', { cls: 'tour-acts' }, [t.back, t.next])
    ]);
    document.body.appendChild(t.el);
  }
  function drawTour() {
    var steps = tourSteps(), st = steps[tour.i], n = steps.length, last = tour.i === n - 1;
    var had = document.activeElement;
    tour.count.textContent = (tour.i + 1) + ' of ' + n;
    tour.text.textContent = '';
    append(tour.text, [h('b', { text: st.title }), ' ' + st.text]);
    tour.back.hidden = tour.i === 0;
    tour.next.hidden = last && !META.demo.connect;
    tour.next.textContent = last ? 'Connect with Hevy' : tour.i === 0 ? 'Show me' : 'Next';
    // a button that just disappeared hands focus to the one that stays
    if (had && had.hidden && tour.el.contains(had)) (had === tour.back ? tour.next : tour.back).focus();
    // the back-to-top button and the end of the page sit above the bar
    document.documentElement.style.setProperty('--tour-h', tour.el.offsetHeight + 'px');
  }
  function showTour(on) {
    if (!tourSteps().length) return;
    if (!tour.el) buildTour();
    tour.el.hidden = !on;
    document.documentElement.classList.toggle('has-tour', !!on);
    if (on) { tour.i = 0; drawTour(); }
  }

  function renderHeader(r) {
    document.documentElement.setAttribute('data-view', state.view);  // I-106: phones show the subtitle on the Overview only
    els.nav.textContent = '';
    VIEWS.forEach(function (v) {
      var on = state.view === v.id;
      els.nav.appendChild(h('button', { cls: 'tab', role: 'tab', 'aria-selected': String(on), title: v.q,
        onclick: function () { goView(v.id); } }, [
        h('span', { cls: 'ticon' }, tabIcon(v.icon)),
        h('span', { cls: 'ttxt' }, [h('span', { cls: 'tlbl', text: v.label }), h('span', { cls: 'tq', text: v.q })])
      ]));
    });
    // phones: the strip scrolls sideways, so bring the selected tab into view (rebuilding the strip
    // resets its scroll to the start). Set scrollLeft directly: scrollIntoView would also scroll the page.
    els.miniRow.textContent = '';
    VIEWS.forEach(function (v) {
      els.miniRow.appendChild(h('button', { cls: 'mt', type: 'button', 'aria-current': state.view === v.id ? 'page' : null, title: v.q,
        onclick: function () { goView(v.id); } }, [h('span', { cls: 'ticon' }, tabIcon(v.icon)), h('span', { text: v.label })]));
    });
    if (!els.mini.hidden) centerMini();
    var selTab = els.nav.querySelector('[aria-selected="true"]');
    if (els.nav.scrollWidth > els.nav.clientWidth && selTab) {
      var nr = els.nav.getBoundingClientRect(), tr = selTab.getBoundingClientRect();
      els.nav.scrollLeft += tr.left - nr.left - (nr.width - tr.width) / 2;
    }
    navEdges();
    var pickRange = function (v) {
      if (v === 'custom' && state.customFrom === null) { var cur = getRange(); state.customFrom = cur.start; state.customTo = cur.end; }
      state.preset = v;
    };
    els.titleCont.textContent = state.focus !== 'all' ? ' · ' + state.focus : '';
    els.sub.textContent = (META.demo ? 'Sample data: ' + META.demo.name + ' is a fictional lifter. ' + (META.demo.about ? META.demo.about + ' ' : '') : 'Strength, consistency, balance, effort and flow from your Hevy workouts. ') +
      'All-time bests, PRs and streaks count from ' + fDate(M.dataStart) + (HIST_FROM ? ', the date set in Settings.' : ', when logging began.');
    els.custom.textContent = '';
    if (state.preset === 'custom') {
      var mk = function (val, key) {
        return h('input', { type: 'date', value: ds(val), min: ds(firstFullWeekStart()), max: ds(lastFullWeekEnd()), 'aria-label': key === 'customFrom' ? 'From (snaps to ' + (WS ? 'Sunday' : 'Monday') + ')' : 'To (snaps to ' + (WS ? 'Saturday' : 'Sunday') + ')',
          onchange: function (ev) { if (ev.target.value) { state[key] = dn(ev.target.value); render(); } } });
      };
      append(els.custom, [mk(r.start, 'customFrom'), '–', mk(r.end, 'customTo')]);
    }
    // the week in progress, beside the filter chips
    els.period.textContent = '';
    // I-34: the week in progress, as the weekly target sees it (every workout, whatever the focus filter)
    var cw = weekStart(M.today), soFar = M.workouts.filter(function (w) { return w.d >= cw && countsT(w); }).length;
    // say "more", so "2 workouts · 1 more to reach 3" can't be read as "1 of the 2 met the target"
    var toGo = TGT ? (soFar >= TARGET ? (STRETCH !== null && soFar >= STRETCH ? 'stretch goal of ' + STRETCH + ' reached ★' : 'target of ' + TARGET + ' reached') : (TARGET - soFar) + ' more to reach the target of ' + TARGET) : null;
    append(els.period, [
      h('span', { cls: 'pitem pchip', title: 'The week of ' + fDate(cw, false) + ' shows on a faint band on the weekly charts. It joins the totals and comparisons once it ends.' }, [
        h('span', { cls: 'pk', text: 'This week so far' }), h('b', { text: soFar + ' workout' + (soFar === 1 ? '' : 's') }), toGo ? h('span', { cls: 'pn', text: toGo }) : null])
    ]);
    var pre = presetById(state.preset) || presetById(defaultPreset());
    els.fsum.textContent = '';
    // Filters (owner, 20 Dec): two chips, each opening its own menu. The range chip carries the dates it covers,
    // and its menu lists each range with its dates; the focus menu gives each focus's workouts in the range.
    var short = function (a, b) { return yearOf(a) === yearOf(M.today) && yearOf(b) === yearOf(M.today) ? fDate(a, false) + ' – ' + fDate(b, false) : fDate(a) + ' – ' + fDate(b); };
    var rangeOf = function (p) { var sv = state.preset; state.preset = p.id; var q = getRange(); state.preset = sv; return q; };
    var rItems = PRESETS.filter(function (p) { return p.id !== 'custom'; }).map(function (p) {
      var q = rangeOf(p);
      return { text: p.weeks ? 'Last ' + fWeeks(p.weeks) : 'All weeks', sub: short(q.start, q.end), checked: p.id === state.preset, pick: function () { pickRange(p.id); render(); } };
    });
    if (presetById('custom')) rItems.push({ text: 'Pick dates…', sub: 'whole weeks', checked: state.preset === 'custom', pick: function () { pickRange('custom'); render(); } });
    var fCount = function (f) { return M.workouts.filter(function (w) { return inR(w.d, r.start, r.end) && (f === 'all' || hasFocus(w, f)); }).length; };
    var fItems = ['all'].concat(FOCI.filter(function (f) { return f === state.focus || M.workouts.some(function (q) { return hasFocus(q, f); }); })).map(function (f) {
      var n = fCount(f);
      return { text: f === 'all' ? 'All workouts' : f, sub: n + ' workout' + (n === 1 ? '' : 's'), checked: f === state.focus, pick: function () { state.focus = f; render(); } };
    });
    var rName = pre.id === 'custom' ? 'Dates · ' + fWeeks(r.weeks) : pre.weeks ? pre.label : 'All weeks';
    append(els.fsum, [
      chipMenu('fc-range', 'Date range: ' + rName + ', ' + r.label, [h('b', { text: rName }), pre.id === 'custom' ? null : h('span', { cls: 'fc-sub', text: short(r.start, r.end) })], rItems,
        r.hasPrev ? 'Compared with the ' + fWeeks(r.weeks) + ' before: ' + short(r.prevStart, r.prevEnd) : 'No earlier period to compare with'),
      chipMenu('fc-focus' + (state.focus !== 'all' ? ' on' : ''), 'Workout focus: ' + (state.focus === 'all' ? 'All workouts' : state.focus), [h('b', { text: state.focus === 'all' ? 'All workouts' : state.focus })], fItems),
      pre.id === 'custom' ? els.custom : null]);
    // the icon shows the theme a click switches to: a moon in light mode, a sun in dark mode
    var next = state.theme === 'dark' ? 'light' : 'dark';
    els.theme.setAttribute('aria-label', 'Switch to ' + next + ' theme');
    els.theme.setAttribute('title', 'Switch to ' + next + ' theme');
    els.theme.textContent = '';
    els.theme.appendChild(themeIcon(next));
  }

  function deltaEl(cur, prev, opts) {
    opts = opts || {};
    if (prev === null || prev === undefined || cur === null) return h('div', { cls: 'delta', text: 'no earlier period' });
    var d = opts.pct ? (prev ? (cur - prev) / prev * 100 : null) : cur - prev;
    if (d === null) return h('div', { cls: 'delta', text: opts.zeroPrev || '—' });
    var dp = opts.dec || opts.pct;  // a % prints one decimal, so round it to one (it was rounded to a whole number, so 26.7% showed as 27.0%)
    var r = Math.round(d * (dp ? 10 : 1)) / (dp ? 10 : 1);
    // a signed change in a small pill, no arrow (the cards' style). Tinted teal or coral where more is better
    // (workouts, sets, volume); grey where a change is neither (duration, PRs: opts.neutral) (owner, 18 Dec).
    // "vs prior" is said once, under the tiles.
    if (opts.pct) r = Math.round(r);
    var tone = !r || opts.neutral ? '' : r > 0 ? ' up' : ' down';
    var txt = r === 0 ? '±0' + (opts.pct ? '%' : opts.unit || '') : (r > 0 ? '+' : '−') + (opts.pct ? f0(Math.abs(r)) + '%' : (opts.dec ? f1(Math.abs(r)) : f0(Math.abs(r))) + (opts.unit || ''));
    return h('span', { cls: 'pip kpi-pip' + tone, title: (opts.vs || 'vs prior period'), text: txt });
  }
  function foldTakeaway() {
    var t = els.takeaway, b = els.tkMore;
    t.classList.remove('folded');
    var narrow = window.matchMedia && window.matchMedia('(max-width: 767px)').matches;
    if (!narrow) { b.hidden = true; return; }
    t.classList.add('folded');
    var clipped = t.scrollHeight > t.clientHeight + 2;
    if (!clipped) { t.classList.remove('folded'); b.hidden = true; return; }
    if (state.tkOpen) t.classList.remove('folded');
    b.hidden = false; b.textContent = state.tkOpen ? 'Show less' : 'Show the full summary';
    b.setAttribute('aria-expanded', state.tkOpen ? 'true' : 'false');
  }
  function kpi(label, val, unit, delta, tipKey) {
    // the change pill sits beside the label, so the number keeps the tile's full width; a sentence
    // ("no earlier period") goes below the number
    var pill = delta && delta.classList && delta.classList.contains('pip');
    return h('div', { cls: 'kpi' }, [h('div', { cls: 'lbl kpi-head' }, [(function () { var ls = label.indexOf('|') > 0 ? h('span', null, [h('span', { cls: 'l-full', text: label.split('|')[0] }), h('span', { cls: 'l-short', text: label.split('|')[1] })]) : h('span', { text: label }); return tipKey ? explain(ls, J(tipKey)[0], J(tipKey)[1]) : ls; })(), pill ? delta : null]), h('div', { cls: 'big' }, [val, unit ? h('span', { cls: 'unit', text: unit }) : null]), pill ? null : delta]);
  }
  function renderKpis(r) {
    var cur = periodStats(r.start, r.end), prev = r.hasPrev ? periodStats(r.prevStart, r.prevEnd) : null;
    var P = function (k) { return prev ? prev[k] : null; };
    els.kpis.textContent = '';
    append(els.kpis, [
      kpi('Workouts', kpiNum(cur.workouts), null, deltaEl(cur.workouts, P('workouts'), { vs: r.vs })),
      kpi('Working sets|Sets', kpiNum(cur.sets), null, deltaEl(cur.sets, P('sets'), { vs: r.vs }), 'sets'),
      // no load in either period (bodyweight-only or cardio-only): say so rather than "0 kg" and "—"
      !cur.volume && !P('volume') && cur.workouts ? kpi('Working volume|Volume', '—', null, h('div', { cls: 'delta', text: 'no sets with added weight' })) :
        kpi('Working volume|Volume', kpiNum(cur.volume), WU, deltaEl(cur.volume, P('volume'), { pct: true, vs: r.vs, zeroPrev: 'none in the prior period' }), 'volume'),
      kpi('Avg duration', f0(cur.avgDur), 'min', deltaEl(cur.avgDur, P('avgDur'), { neutral: true, unit: ' min', vs: r.vs })),
      kpi('PRs', kpiNum(cur.prs), null, deltaEl(cur.prs, P('prs'), { neutral: true, vs: r.vs }), 'prs'),  // fewer PRs is normal as training matures: grey
    ]);
    // the "± change vs prior" line sits under the tiles, outside their row, so it stays put when the row swipes on a phone
    els.kpiNote.textContent = '';
    if (r.hasPrev) append(els.kpiNote, [h('span', { cls: 'pip', text: '±' }), ' change ' + r.vs]);
    // (the strip's old native tooltip about PRs is now the PRs label's own explanation)
    scrollEdges(els.kpis);  // reading the widths lays the row out now, so this is right from the first render
    requestAnimationFrame(function () { scrollEdges(els.kpis); });
    return cur;
  }

  // I-105: a bold name in the takeaway ("Legs", "Shoulder Press (Dumbbell)", "Traps") is linked to its marks on
  // the page, tagged data-hl: hovering or focusing it fades every other tagged mark, so its row, bar or muscle
  // stands out; a click or tap also scrolls the first one into view. Names with no mark on the page stay plain.
  function linkTakeaway() {
    var view = els.view, timer = null;
    var marks = function (name) { return Array.prototype.filter.call(view.querySelectorAll('[data-hl]'), function (el) { return el.getAttribute('data-hl') === name && el.getClientRects().length; }); };
    var off = function () { view.classList.remove('hl-on'); Array.prototype.forEach.call(view.querySelectorAll('.hl'), function (el) { el.classList.remove('hl'); }); };
    var on = function (list) { off(); clearTimeout(timer); view.classList.add('hl-on'); list.forEach(function (el) { el.classList.add('hl'); }); };
    Array.prototype.forEach.call(els.takeaway.querySelectorAll('b'), function (b) {
      var name = b.textContent, list = marks(name);
      if (!list.length) return;
      b.className = 'tk-link'; b.tabIndex = 0;
      b.title = 'Show ' + name + ' on the charts';
      b.addEventListener('mouseenter', function () { on(list); });
      b.addEventListener('mouseleave', off);
      b.addEventListener('focus', function () { on(list); });
      b.addEventListener('blur', off);
      var show = function () {
        on(list);
        var el = list[0], box = el.getBoundingClientRect();
        if (box.top < 0 || box.bottom > window.innerHeight) el.scrollIntoView({ behavior: smoothOrNot(), block: 'center' });
        timer = setTimeout(off, 2500);
      };
      b.addEventListener('click', show);
      b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
    });
  }

  // the slim tab bar scrolls so the current view's tab sits in the middle (where the row is wider than the screen)
  function centerMini() {
    var row = els.miniRow, sel = row.querySelector('[aria-current]');
    if (!sel || row.scrollWidth <= row.clientWidth) return;
    var rb = row.getBoundingClientRect(), sb = sel.getBoundingClientRect();
    row.scrollLeft += (sb.left + sb.width / 2) - (rb.left + rb.width / 2);
    scrollEdges(row);
  }
  function render() {
    if (!M) return;
    hideTip();
    var r = getRange();
    renderHeader(r);
    var cur = renderKpis(r);
    // Hold the view's height while it is rebuilt: charts measure their width as they draw, and a
    // layout with an empty view would clamp the scroll position back to the top.
    els.view.style.minHeight = els.view.offsetHeight + 'px';
    els.view.textContent = '';
    var takeaway;
    if (state.view === 'overview') takeaway = viewOverview(r, cur);
    else if (state.view === 'strength') takeaway = viewStrength(r);
    else if (state.view === 'consistency') takeaway = viewConsistency(r);
    else if (state.view === 'balance') takeaway = viewBalance(r);
    else if (state.view === 'flow') takeaway = viewFlow(r);
    else takeaway = viewEffort(r);
    els.takeaway.textContent = '';
    append(els.takeaway, rich(takeaway));
    linkTakeaway();
    foldTakeaway();
    scrollEdges(els.kpis);
    chartRoles(els.view);
    els.view.style.minHeight = '';
    // week charts that scroll sideways open on the latest week (I-43), and fade on whichever edge has
    // more weeks past it, as the tab strip does, so it's clear they can be swiped
    Array.prototype.forEach.call(els.view.querySelectorAll('.scroll-x.latest'), function (el) {
      el.scrollLeft = el.scrollWidth;
      // scrollers with the same data-sync value move together (the Consistency calendar and its weekly bars)
      var mates = el.dataset.sync ? Array.prototype.filter.call(els.view.querySelectorAll('[data-sync="' + el.dataset.sync + '"]'), function (m) { return m !== el; }) : [];
      el.addEventListener('scroll', function () {
        scrollEdges(el);
        mates.forEach(function (m) { if (Math.abs(m.scrollLeft - el.scrollLeft) > 0.5) m.scrollLeft = el.scrollLeft; });
      }, { passive: true });
      scrollEdges(el);
    });
    els.foot.textContent = (META.demo ? 'Data: made-up sample · Generated ' : 'Data: Hevy · Data as of ') +  // no personal credit (owner's choice, 17 Dec)
      fDate(dn(M.asOf.slice(0, 10))) + ', ' + fTime(M.asOf.replace('T', ' '));
  }

  // ======================================================================== shared sentences
  function muscleSentence(r) {
    var g = muscleStats(r.start, r.end), arr = Object.keys(g).map(function (k) { return g[k]; })
      .filter(function (x) { return mval(x, 'sets') > 0 && NOT_A_MUSCLE.indexOf(x.name) < 0; }).sort(function (a, b) { return mval(b, 'sets') - mval(a, 'sets'); });  // Full Body, Cardio etc. aren't muscles (the Balance tab still lists them)
    if (!arr.length) return { text: 'no working sets', arr: arr };
    var lo = arr[arr.length - 1];
    // a .5 in the sentence needs the half-credit rule beside it (the Balance card's key is further down)
    var half = state.secondary && [arr[0], lo].some(function (x) { var v = mval(x, 'sets'); return Math.abs(v - Math.round(v)) > 0.01; });
    return { text: '**' + arr[0].name + '** got the most working sets (' + fSets(mval(arr[0], 'sets')) + ') and **' + lo.name + '** the fewest (' + fSets(mval(lo, 'sets')) + ')' +
      (half ? ', with secondary muscles at ½' : ''), arr: arr };
  }

  // The push / pull / legs split in one line, shared by the Overview and Balance takeaways (I-85) so the two
  // never disagree: no sets of a group, a group under half the biggest ("made up just"), a shift of 5+ points,
  // or else a balanced split. Null under a focus filter or with no sets.
  function splitLine(r) {
    if (state.focus !== 'all') return null;
    var mx = mixStats(r.start, r.end), pmx = r.hasPrev ? mixStats(r.prevStart, r.prevEnd) : null;
    if (!mx.total) return null;
    var sh = MAIN_FOCI.map(function (g) { return { g: g, p: Math.round(mx.n[g] / mx.total * 100), d: pmx && pmx.total ? Math.round(mx.n[g] / mx.total * 100) - Math.round(pmx.n[g] / pmx.total * 100) : null }; });
    var hiS = Math.max.apply(null, sh.map(function (x) { return x.p; })), loS = sh.reduce(function (a, x) { return x.p < a.p ? x : a; });
    var mover = sh.filter(function (x) { return x.d !== null; }).sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); })[0];
    var loWip = wipOnlyFoci(r).filter(function (x) { return x.f === loS.g; })[0];
    if (!loS.p) return 'No **' + loS.g + '** sets in this range' + (loWip ? ' (' + loWip.n + ' ' + loS.g + ' workout' + (loWip.n === 1 ? '' : 's') + ' this week so far)' : '') + '.';
    if (loS.p < hiS / 2) return '**' + loS.g + '** made up just **' + loS.p + '%** of your sets' + (loS.d ? ' (' + (loS.d > 0 ? '+' : '−') + Math.abs(loS.d) + ' points)' : '') + '.';
    if (mover && Math.abs(mover.d) >= 5) return '**' + mover.g + '** ' + (mover.d > 0 ? 'rose' : 'fell') + ' to **' + mover.p + '%** of your sets (' + (mover.d > 0 ? '+' : '−') + Math.abs(mover.d) + ' points).';
    return sh.map(function (x, i) { return (i ? x.g.toLowerCase() : x.g) + ' ' + x.p + '%'; }).join(', ') + ' of your sets: a balanced split.';
  }
  // "No Legs workout since 3 Nov (6 weeks)": a main focus that has gone quiet (all workouts only; only a focus
  // trained in this range or the one it is compared with, so a long-dropped focus is not named)
  function gapLine(r) {
    var gaps = state.focus !== 'all' ? [] : GAP_FOCI.map(function (f) { var g = focusGap(f, r); return g && g.last.d >= (r.hasPrev ? r.prevStart : r.start) ? { f: f, g: g } : null; }).filter(Boolean);
    return gaps.map(function (x, i) { return (i ? 'n' : 'N') + 'o **' + x.f + '** workout since ' + fDate(x.g.last.d, false) + ' (' + x.g.weeks + ' week' + (x.g.weeks === 1 ? '' : 's') + ')'; }).join(' and ');
  }
  // What "neglected" means on Balance (I-89, owner 20 Dec), from the user's own history, the same for the takeaway
  // and the body-map key. Every muscle on the figure (plus any other muscle group logged) with no sets in the range
  // is either dropped (it had sets before the range: real neglect, named first) or never trained (no sets since
  // logging began: not part of their training, so the takeaway leaves it out and the key marks it gently).
  // Among the muscles trained in the range, patchy is the one with the most complete weeks without a set (the
  // heatmap's None cells), fewer sets breaking a tie. Secondary muscles count when the switch is on, as on the
  // charts; the focus filter applies too.
  function muscleNeglect(r) {
    var w0 = weekStart(r.start), nW = Math.floor((weekStart(r.end) - w0) / 7) + 1, seen = {}, info = {};
    var at = function (m) { return info[m] || (info[m] = { name: m, now: 0, prev: 0, before: 0, last: null }); };
    var add = function (m, d) {
      var o = at(m);
      if (d >= r.start && d <= r.end) { o.now++; seen[m + '|' + weekStart(d)] = 1; }
      else if (d < r.start) { o.before++; if (o.last === null || d > o.last) o.last = d; if (r.hasPrev && d >= r.prevStart) o.prev++; }
    };
    M.sets.forEach(function (st) {
      if (st.d > r.end || !st.working || !(st.reps > 0) || !fw(M.wById[st.wid])) return;
      add(st.muscle, st.d);
      if (state.secondary) st.secondary.forEach(function (m) { add(m, st.d); });
    });
    BODY_MUSCLES.forEach(at);
    var all = Object.keys(info).filter(function (m) { return NOT_A_MUSCLE.indexOf(m) < 0; }).map(function (m) { return info[m]; });
    var idle = all.filter(function (o) { return !o.now; });
    var patchy = nW < 2 ? null : all.filter(function (o) { return o.now; }).map(function (o) {
      var empty = 0;
      for (var k = 0; k < nW; k++) if (!seen[o.name + '|' + (w0 + k * 7)]) empty++;
      return { name: o.name, empty: empty, sets: o.now };
    }).sort(function (x, y) { return y.empty - x.empty || x.sets - y.sets; })[0] || null;
    return {
      dropped: idle.filter(function (o) { return o.before; }).sort(function (x, y) { return y.before - x.before; }),
      never: idle.filter(function (o) { return !o.before; }).map(function (o) { return o.name; }),
      patchy: patchy, weeks: nW
    };
  }

  // ======================================================================== OVERVIEW
  function viewOverview(r, cur) {
    var weeks = r.len / 7;
    var ms = muscleSentence(r);
    var ladder = M.exList.map(function (ex) { return exInRange(ex, r); }).filter(function (x) { return x && x.pct !== null; })
      .sort(function (a, b) { return b.pct - a.pct; });  // % so a machine lift's big kg numbers don't outrank a dumbbell lift's
    // I-118: weighted pull-ups and dips count only the added weight, so 15 → 20 kg reads +33% and outranked every
    // real lift. They stay on the Strength ladder (as "kg added"); the Overview ranks them only when nothing else compares.
    var plainLifts = ladder.filter(function (x) { return !x.ex.added; });
    if (plainLifts.length) ladder = plainLifts;

    var grid = h('div', { cls: 'grid2' });
    // Q1
    var c1 = h('section', { cls: 'card' }, [cardTitle('strength', 'Q1', 'Am I getting ', 'stronger', '?'),
      legend([{ text: 'Est. 1RM change, best early → best recent', tip: 'e1rm' }, { color: 'var(--good)', label: 'Up' }, { color: 'var(--bad)', label: 'Down' }])]);
    // no weighted lift to compare: bodyweight moves and holds, by their best set, take the card
    var bwCard = !ladder.length;
    if (bwCard) ladder = bwRows(r).filter(function (x) { return x.pct !== null; }).sort(byGain);
    var top = ladder.length > 6 ? ladder.slice(0, 4).concat(ladder.slice(-2)) : ladder;
    // the key lists only what the bars show (every lift up: no "Down")
    var upDown = [top.some(function (x) { return x.pct >= 0; }) ? { color: 'var(--good)', label: 'Up' } : null, top.some(function (x) { return x.pct < 0; }) ? { color: 'var(--bad)', label: 'Down' } : null].filter(Boolean);
    if (top.length) c1.replaceChild(legend([bwCard ? { text: 'Best set change, best early → best recent', tip: 'bestset' } : { text: 'Est. 1RM change, best early → best recent', tip: 'e1rm' }].concat(upDown)), c1.lastChild);
    // Q2
    var c2 = h('section', { cls: 'card' }, [cardTitle('consistency', 'Q2', 'Am I ', 'consistent', '?'), weekLegend(r)]);
    grid.appendChild(c1); grid.appendChild(c2);
    // Q3
    var c3 = h('section', { cls: 'card' }, [cardTitle('balance', 'Q3', 'Is my training ', 'balanced', '?'), legend((state.secondary ? [{ shape: 'sq', color: 'var(--good)', label: 'Primary', tip: 'primary' }, { shape: 'sq', color: 'var(--secondary)', label: 'Secondary (½)', tip: 'secondary' }] : ['Primary muscle only'])
      .concat(r.hasPrev ? [{ shape: 'prior', label: 'Prior ' + r.weeks + ' wks', tip: 'prior' }] : []))]);
    // Q4
    var c4 = h('section', { cls: 'card' }, [cardTitle('effort', 'Q4', 'How ', 'hard', ' am I working?'), legend([{ color: 'var(--text-muted)', label: 'Workout' }, { shape: 'line', color: 'var(--good)', label: ROLL + '-workout avg', tip: 'avg' }, noLoadKey(r), wipKey(r)].filter(Boolean))]);  // I-103: "This week so far", as in every other key
    c4.querySelector('.legend').classList.add('tight');  // four short items: closer gaps keep them on one line on a phone
    grid.appendChild(c3); grid.appendChild(c4);
    els.view.appendChild(grid);
    // charts need laid-out widths
    if (top.length) {
      var more = ladder.length - top.length;
      c1.appendChild(changeBars(top, c1, more > 0 ? { gapAfter: 4, gapText: '⋯ ' + more + ' more exercise' + (more === 1 ? '' : 's') } : null));
      // one short line (it was three): what's shown, and the one rule that matters
      c1.appendChild(h('p', { cls: 'note', text: (more > 0 ? 'Top 4 and bottom 2 of ' + ladder.length + (bwCard ? ' moves. ' : ' lifts. ') : '') +
        (bwCard ? 'No weighted lifts, so these are bodyweight moves and holds: best set of reps, or longest hold.' : 'Est. 1RM: the most you could lift once, estimated from sets of ' + MAX_RELIABLE_REPS + ' reps or fewer' + (top.some(function (x) { return x.ex.highRepOnly; }) ? ' (or from higher-rep sets, for a lift never done for fewer).' : '.')) }));
    } else {
      // nothing to compare in this range: a longer range that has something, else the baselines
      var single = strengthRows(r).concat(bwRows(r)), alt = rangeToCompare(r);
      c1.removeChild(c1.lastChild);  // the change legend
      if (alt) append(c1, [h('p', { cls: 'note', text: single.length ? 'Nothing was logged twice in this range, so there is no change to show yet.' : 'No strength sets in this range.' }), rangeButton(alt)]);
      else if (single.length) append(c1, [h('p', { cls: 'note', text: BASELINE_NOTE })].concat(baselineList(single, 5)));
      else c1.appendChild(h('p', { cls: 'note', text: 'No strength sets in this range: no lifts with weight, and no bodyweight moves or holds.' }));
    }
    c1.appendChild(h('button', { cls: 'linkbtn open', text: 'Open the exercise ladder →', onclick: function () { goView('strength'); } }));
    c2.appendChild(h('div', { cls: 'scroll-x latest' }, weeklyBars(r, widthOf(c2), 150)));
    // the target in numbers (fills the space the shorter chart leaves beside the Strength card)
    var ts2 = targetStats(r), st2 = streaks(), wk = function (n) { return n === 1 ? 'wk' : 'wks'; };
    c2.appendChild(h('div', { cls: 'ov-stats' }, [
      h('div', null, [h('div', { cls: 'lbl', text: TGT ? 'Weeks on target' : 'Weeks trained' }), h('div', { cls: 'big' }, [String(ts2.on), h('span', { cls: 'unit', text: '/ ' + ts2.total })])]),
      h('div', null, [h('div', { cls: 'lbl', text: 'Workouts a week' }), h('div', { cls: 'big', text: f1(ts2.perWeek) })]),
      h('div', null, [h('div', { cls: 'lbl', text: 'Current streak' }), h('div', { cls: 'big' }, [String(st2.current), h('span', { cls: 'unit', text: wk(st2.current) })])])
    ]));
    // with all workouts the takeaway above already says this, so the card only repeats it under a focus filter
    if (ts2.lateHalf && state.focus !== 'all') c2.appendChild(h('p', { cls: 'note ov-trend', text: 'All ' + ts2.misses + (TGT ? ' missed weeks' : ' weeks without a workout') + ' were in the last ' + ts2.lateHalf + '.' }));
    if (state.focus !== 'all') c2.appendChild(h('p', { cls: 'note', text: 'All workouts: the weekly target ignores the focus filter.' }));
    c2.appendChild(h('button', { cls: 'linkbtn open', text: 'Open consistency →', onclick: function () { goView('consistency'); } }));
    // biggest rise and drop in working sets vs the prior period (in sets, not %, so a small group's 1 → 3 doesn't lead)
    var rise = null, drop = null, gPrev = null;
    if (r.hasPrev) {
      var gNow = muscleStats(r.start, r.end); gPrev = muscleStats(r.prevStart, r.prevEnd);
      var ch = Object.keys(gNow).concat(Object.keys(gPrev)).filter(function (n, i, a) { return a.indexOf(n) === i; }).map(function (n) {
        var a = gNow[n] ? mval(gNow[n], 'sets') : 0, b = gPrev[n] ? mval(gPrev[n], 'sets') : 0;
        return { name: n, d: a - b };
      }).sort(function (a, b) { return b.d - a.d; });
      ch = ch.filter(function (x) { return NOT_A_MUSCLE.indexOf(x.name) < 0; });
      rise = ch[0] && ch[0].d > 0 ? ch[0] : null; drop = ch.length && ch[ch.length - 1].d < 0 ? ch[ch.length - 1] : null;
    }
    // most and least trained, plus the biggest rise and drop, so every group the card or the takeaway names is on the chart
    var keep = ms.arr.map(function (g, i) { return i < 6 || i >= ms.arr.length - 2 || (rise && g.name === rise.name) || (drop && g.name === drop.name); });
    var shown = ms.arr.filter(function (g, i) { return keep[i]; }), gaps = [];
    for (var gi = 0, run = 0; gi <= ms.arr.length; gi++) {
      if (gi < ms.arr.length && !keep[gi]) { run++; continue; }
      if (run) gaps.push({ after: keep.slice(0, gi).filter(Boolean).length, text: '⋯ ' + run + ' more group' + (run === 1 ? '' : 's') });
      run = 0;
    }
    // the answer to "balanced?" first (owner, 18 Dec): the push / pull / legs split of working sets, the lowest
    // in coral when it is under half the highest. All workouts only: under a focus filter it is one group.
    if (state.focus === 'all') { var split = balanceSplit(r); if (split) c3.appendChild(split); }
    var wn3 = wipNote(r); if (wn3) c3.appendChild(wn3);
    var marks = {};
    if (rise) marks[rise.name] = 'up'; if (drop) marks[drop.name] = 'down';
    c3.appendChild(muscleBars(shown, gPrev, 'sets', widthOf(c3), true, { gaps: gaps, marks: marks }));
    // the chart's caption sits right under it (as on the Strength card), before the figures: one line
    // always shown: it carries the measure now that the key is just the marks
    if (ms.arr.length) c3.appendChild(h('p', { cls: 'note', text: gaps.length ? 'Working sets: top 6, bottom 2' + (shown.length > 8 ? ', biggest change' : '') + ' of ' + ms.arr.length + ' groups.' : 'Working sets by muscle group.' }));
    if (r.hasPrev) {
      // the group name carries the colour (it matches its name in the bars); the change is a plain signed number
      var item = function (lbl, x) { return h('div', null, [h('div', { cls: 'lbl', text: lbl }), h('div', { cls: 'big ' + (x.d > 0 ? 'up' : 'down'), text: x.name }),
        h('div', { cls: 'delta plain', text: (x.d > 0 ? '+' : '−') + fSets(Math.abs(x.d)) + ' sets vs prior' })]); };  // the key names the prior period
      if (rise || drop) c3.appendChild(h('div', { cls: 'ov-stats ov-moves' }, [rise ? item('Biggest rise', rise) : null, drop ? item('Biggest drop', drop) : null]));
    }
    c3.appendChild(h('button', { cls: 'linkbtn open', text: 'Open balance →', onclick: function () { goView('balance'); } }));
    if (hasLoad(r)) {
      var effortSvg = focusVolumeRows(r, widthOf(c4), true);
      c4.appendChild(effortSvg);
      c4.appendChild(h('p', { cls: 'note', text: 'Volume per workout (' + WU + '); each row has its own scale.' + (r.hasPrev ? ' Prior: ' + r.weeks + ' wks.' : '') }));
    }
    else if (workoutsIn(r.start, r.end).length) {
      c4.replaceChild(legend([{ color: 'var(--load-bar)', label: 'Working sets per week' }, wipKey(r)].filter(Boolean)), c4.lastChild);
      c4.appendChild(h('p', { cls: 'note', text: NO_LOAD_NOTE }));
      c4.appendChild(weeklyLoad(r, widthOf(c4), 'sets'));
    }
    c4.appendChild(h('button', { cls: 'linkbtn open', text: 'Open effort →', onclick: function () { goView('effort'); } }));
    // side by side (desktop), the Balance card is usually taller: the Effort rows grow to use the space instead of
    // leaving a gap under the card's link (owner, 18 Dec), up to 150px a row so a single row can't get tall
    if (effortSvg && c3.getBoundingClientRect().top === c4.getBoundingClientRect().top) {
      var spare = c3.lastChild.getBoundingClientRect().bottom - c4.lastChild.getBoundingClientRect().bottom;
      var nRows = effortSvg.querySelectorAll('text.rowhead').length / 2;
      if (spare > 8 && nRows) {
        var fitted = focusVolumeRows(r, widthOf(c4), true, { rowH: Math.min(150, Math.floor(96 + spare / nRows)) });
        c4.replaceChild(fitted, effortSvg);
      }
    }

    // a focus that has gone quiet is the most actionable line, so it comes first
    var gapTxt = gapLine(r);
    // with all workouts, the weekly target says more than an average per week (which can hide a slide)
    var ts = targetStats(r);
    var freq = state.focus !== 'all' || !ts.total ? 'you trained **' + f1(cur.workouts / weeks) + '×/week**' :
      (TGT ? 'you were on target **' : 'you trained in **') + ts.on + ' of ' + ts.total + '** week' + (ts.total === 1 ? '' : 's') + (ts.lateHalf ? ', but all ' + ts.misses + (TGT ? ' misses' : ' weeks off') + ' came in the last ' + ts.lateHalf : '');
    // one short line per question (owner, 18 Dec), saying what the cards don't: the gap alert first, then how
    // often, then strength, balance and effort. PR counts and most/least-trained muscles are left to the tiles
    // and the cards.
    var lines = [r.phrase + ': ' + freq + '.'];  // I-101: every tab opens "In the last 12 weeks: …"
    var lead = ladder.length ? ladder[0] : null, worst = ladder.length > 1 ? ladder[ladder.length - 1] : null;
    if (lead && lead.pct > 0) lines.push('**' + lead.ex.name + '** led your strength gains (**+' + f0(lead.pct) + '%** ' + (bwCard ? 'best set' : 'est. 1RM') + ')' +  // a bodyweight-only lifter: reps or hold, never est. 1RM (owner, 20 Dec)
      (worst && worst.pct <= -5 ? '; ' + worst.ex.name + ' slipped (−' + f0(-worst.pct) + '%).' : '.'));
    else if (lead) lines.push((bwCard ? 'No move gained in its best set' : 'No lift gained est. 1RM') + ' in this range' + (worst && worst.pct < 0 ? '; ' + worst.ex.name + ' fell the most (−' + f0(-worst.pct) + '%).' : '.'));
    var spl = splitLine(r); if (spl) lines.push(spl);
    if (r.hasPrev && hasLoad(r)) {
      var wsNow = workoutsIn(r.start, r.end), wsPrev = workoutsIn(r.prevStart, r.prevEnd);
      var ef = MAIN_FOCI.map(function (f) { var a = focusAvgVolume(wsNow, f), b = focusAvgVolume(wsPrev, f); return a !== null && b ? { f: f, d: Math.round((a - b) / b * 100) } : null; }).filter(Boolean)
        .sort(function (a, b) { return b.d - a.d; });
      if (ef.length) lines.push('Volume per workout: ' + ef.map(function (x, i) { var t = x.f + ' ' + (x.d > 0 ? '+' : x.d < 0 ? '−' : '±') + Math.abs(x.d) + '%'; return i ? t : '**' + t + '**'; }).join(', ') + '.');
    }
    return (gapTxt ? '!! ' + gapTxt + '.\n' : '') + lines.join('\n');
  }

  // horizontal diverging bars of e1RM change in % (overview Q1). % compares lifts of very different
  // loads fairly; the kg change rides along in the label. The zero line sits where the data needs it
  // (no empty half for drops when there are few or none), so names stay close to their bars.
  // opts.gapAfter / gapText: a "⋯ n more exercises" row after that many bars (the Overview's top 4 and bottom 2)
  function changeBars(items, host, opts) {
    opts = opts || {};
    var gapAt = opts.gapAfter || 0, rowH = 26;
    var rowOf = function (i) { return gapAt && i >= gapAt ? i + 1 : i; };
    var w = widthOf(host, 560), hgt = (items.length + (gapAt ? 1 : 0)) * rowH + 6;
    // names measured, not counted: a 33-character name overran the 220px label column into its bar label
    var labelW = Math.min(220, w * 0.42, Math.max.apply(null, items.map(function (it) { return textW(it.ex.name, 12); })) + 12);
    // one naming rule for every row: full names if they all fit, otherwise every name without its equipment
    // (unless two rows would then read the same), so one row doesn't keep "(Dumbbell)" while another loses it
    var allFit = items.every(function (it) { return textW(it.ex.name, 12) <= labelW - 10; });
    var names = items.map(function (it) {
      var dup = items.some(function (o) { return o !== it && o.ex.base === it.ex.base; });
      return fitText(allFit || dup || !it.ex.base ? [it.ex.name] : [it.ex.base], 12, labelW - 10);
    });
    labelW = Math.min(labelW, Math.max.apply(null, names.map(function (n) { return textW(n, 12); })) + 12);  // shorter names leave the bars more room
    var full = function (it) { if (it.bw) return fBwChange(it); var up = it.pct >= 0; return (up ? '+' : '−') + f0(Math.abs(it.pct)) + '% (' + (up ? '+' : '−') + fKg(Math.abs(it.change)) + ' ' + WU + ')'; };
    // the bar label gives the size of the lift as well as the change: "+74% → 38 kg" (the recent end of the change)
    var withNow = function (it) { var v = it.recent !== undefined ? it.recent : it.current; return (it.pct >= 0 ? '+' : '−') + f0(Math.abs(it.pct)) + '% → ' + (it.bw ? fBw(v, it.unit) : fKg(v) + ' ' + uOf(it.ex)); };
    var posMax = Math.max.apply(null, items.map(function (i) { return i.pct; }).concat([0]));
    var negMax = Math.max.apply(null, items.map(function (i) { return -i.pct; }).concat([0]));
    // room for the labels, measured: "+74% → 38 kg" when the bars keep at least 72px, else % only (phones;
    // the tooltip keeps the kg)
    var pctOnly = function (it) { return (it.pct >= 0 ? '+' : '−') + f0(Math.abs(it.pct)) + '%'; };
    var roomFor = function (fn, up) { return Math.max.apply(null, items.filter(function (it) { return (it.pct >= 0) === up; }).map(function (it) { return textW(fn(it), 12) + 8; }).concat([6])); };
    var lbl = withNow, padL = negMax > 0 ? roomFor(withNow, false) : 6, padR = posMax > 0 ? roomFor(withNow, true) : 6;
    if (w - labelW - padL - padR < 72) { lbl = pctOnly; padL = negMax > 0 ? roomFor(pctOnly, false) : 6; padR = posMax > 0 ? roomFor(pctOnly, true) : 6; }
    var k = Math.max(0, w - labelW - padL - padR) / Math.max(posMax + negMax, 1);
    var zero = labelW + padL + negMax * k;
    var svg = svgBox(w, hgt, 'Estimated 1RM change by exercise, in percent');
    svg.appendChild(s('line', { x1: zero, x2: zero, y1: 0, y2: hgt, stroke: 'var(--rule)' }));
    if (gapAt) svg.appendChild(s('text', { x: 0, y: gapAt * rowH + 4 + 13, text: opts.gapText, style: 'font-size:12px;font-style:italic' }));
    items.forEach(function (it, i) {
      var y = rowOf(i) * rowH + 4, up = it.pct >= 0, len = Math.max(1, Math.abs(it.pct) * k);
      var g = s('g', { 'data-hl': it.ex.name });
      g.appendChild(s('text', { x: 0, y: y + 13, text: names[i], style: 'fill:var(--text);font-size:12px' }));
      var bx = up ? zero : zero - len;
      g.appendChild(s('rect', { x: bx, y: y + 3, width: len, height: 12, rx: 2, fill: up ? 'var(--good)' : 'var(--bad)' }));
      g.appendChild(s('text', { x: up ? zero + len + 4 : zero - len - 4, y: y + 13, 'text-anchor': up ? 'start' : 'end',
        text: lbl(it), style: 'fill:' + (up ? 'var(--good-text)' : 'var(--bad-text)') + ';font-size:12px' }));
      var hit = s('rect', { cls: 'hit', x: 0, y: y, width: w, height: rowH });
      interact(hit, function () { return [it.ex.name, it.bw ? fBw(it.current, it.unit) + (it.unit === 's' ? ' longest hold' : ' best set') : fKg(it.current) + ' ' + uOf(it.ex) + ' est. 1RM', full(it) + ' over ' + it.se.length + ' sessions in range']; },
        function () { openExercise(it.ex, it.bw); }, it.ex.name);
      g.appendChild(hit);
      svg.appendChild(g);
    });
    return svg;
  }

  // Switch page. If the page was scrolled below the tabs (an "Open … →" link at the foot of an Overview
  // card), jump up so the tabs sit at the top and the new page starts under them. Instant, not smooth:
  // it's a new page, not a move within one.
  function goView(id) {
    state.view = id;
    render();
    var top = els.nav.getBoundingClientRect().top + window.scrollY - 8;
    if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
  }

  // ======================================================================== FLOW (I-134)
  // The order exercises are listed in each workout, drawn as a Sankey per focus: each column is a step (1st
  // exercise, 2nd…), band width is the number of workouts. Ported from the prototype, dev/flow.html.
  var FLOW_MIN = 5;  // workouts of a focus in the range before its flow and usual route are drawn
  function flOrd(i) { var t = ['th', 'st', 'nd', 'rd'], v = i % 100; return i + (t[(v - 20) % 10] || t[v] || t[0]); }
  function flShort(n) {
    return String(n).replace(' (Dumbbell)', ' · DB').replace(' (Barbell)', ' · BB').replace(' (Cable)', ' · cable')
      .replace(' (Machine)', ' · machine').replace(' (Smith Machine)', ' · Smith');
  }
  function flPct(k, n) { return Math.round(100 * k / n) + '%'; }
  // [key, count] pairs, most common first (ties keep first-seen order, so a lower step wins)
  function flTally(arr) {
    var t = {}, keys = [];
    arr.forEach(function (k) { if (!(k in t)) { t[k] = 0; keys.push(k); } t[k]++; });
    return keys.map(function (k) { return [k, t[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
  }
  // A workout's exercises in logged order. Stretching and cardio (an exercise logged by time or distance only,
  // no reps or weight in any set) are hidden by default; a timed hold that is a strength move (plank, L-sit,
  // handstand) counts as a lift, as it does on Strength. Reps-only moves (push-ups, burpees) are lifts.
  function flowSeq(w) {
    if (w._flow) return w._flow;
    var out = [], cur = null;
    w.sets.forEach(function (st) {
      if (!cur || cur.order !== st.exOrder) { cur = { order: st.exOrder, name: st.exName, ss: st.ss, timed: true }; out.push(cur); }
      if (st.reps > 0 || st.kg > 0) cur.timed = false;
    });
    out.forEach(function (o) { o.lift = !o.timed || /plank|hold|l-sit|lever|handstand|hang\b/i.test(o.name); });
    return (w._flow = out);
  }
  // A workout's flow focus: its one main focus (Push, Pull or Legs; a Push workout with a core finisher is Push), or
  // its only focus when it has no main one (Core, Cardio). A workout mixing main foci gets a chart of its own
  // ("Push + Pull" for an upper-body day, "Full body" for all three): mixed into either, its order would blur both.
  function flowFocus(w) {
    var main = MAIN_FOCI.filter(function (g) { return w.groups.indexOf(g) >= 0; });
    if (main.length) return main.length === MAIN_FOCI.length ? 'Full body' : main.join(' + ');
    var rest = w.groups.filter(function (g) { return g !== 'Other'; });
    return rest.length ? rest.join(' + ') : null;  // Core, Cardio, or a Core + Cardio day
  }
  // whether a flow focus belongs under the header's focus filter: Push keeps Push, Push + Pull and Full body
  function flowIncludes(f, focus) {
    return focus === 'all' || f.split(' + ').indexOf(focus) >= 0 || (f === 'Full body' && MAIN_FOCI.indexOf(focus) >= 0);
  }
  function flowWorkouts(f, a, b) { return M.workouts.filter(function (w) { return flowFocus(w) === f && inR(w.d, a, b); }); }
  // ws: the workouts of one focus. Returns the steps, the usual route and per-exercise positions.
  function flowModel(ws, warm) {
    var list = ws.map(function (w) {
      var es = flowSeq(w).filter(function (e) { return warm || e.lift; });
      return { w: w, d: w.d, seq: es.map(function (e) { return e.name; }), ss: es.map(function (e) { return e.ss; }) };
    }).filter(function (x) { return x.seq.length; });
    var n = list.length, ex = {};
    list.forEach(function (w) {
      w.seq.forEach(function (name, i) {
        var e = ex[name] || (ex[name] = { name: name, pos: [], n: 0, lastW: null });
        e.pos.push(i + 1);
        if (e.lastW !== w) { e.n++; e.lastW = w; }
      });
    });
    Object.keys(ex).forEach(function (key) {
      var e = ex[key], t = flTally(e.pos.slice().sort(function (a, b) { return a - b; }).map(String));
      e.mean = e.pos.reduce(function (a, b) { return a + b; }, 0) / e.pos.length;
      e.mode = +t[0][0]; e.modeShare = t[0][1] / e.pos.length;
    });
    // an exercise done at a step in fewer than `min` workouts is grouped as "Other" there (its tooltip names them)
    var min = Math.max(2, Math.ceil(n * 0.05)), steps = 1;
    var reach = function (k) { return list.filter(function (w) { return w.seq.length > k; }).length; };
    while (steps < 10 && reach(steps) >= min) steps++;
    var colCount = [], other = [], c;
    for (c = 0; c < steps; c++) { colCount.push({}); other.push([]); }
    list.forEach(function (w) { w.seq.slice(0, steps).forEach(function (name, j) { colCount[j][name] = (colCount[j][name] || 0) + 1; }); });
    list.forEach(function (w) {
      w.path = w.seq.slice(0, steps).map(function (name, j) { if (!state.flowGroup || colCount[j][name] >= min) return name; other[j].push(name); return 'Other'; });
    });
    // usual route: from the most common opener, keep taking the most common next exercise among the workouts
    // that have followed the route so far; stop when fewer than `min` remain
    var route = [], follow = list;
    var pick = function (j) { return flTally(follow.map(function (w) { return w.path[j]; }).filter(function (k) { return k && k !== 'Other'; }))[0]; };
    for (c = 0; c < steps; c++) {
      var top = pick(c);
      if (!top || top[1] < min) break;
      follow = follow.filter(function (w) { return w.path[c] === top[0]; });
      route.push({ name: top[0], n: follow.length });
    }
    var avgLen = n ? list.reduce(function (a, w) { return a + w.seq.length; }, 0) / n : 0;
    return { list: list, n: n, steps: steps, ex: ex, min: min, route: route, other: other.map(flTally), avgLen: avgLen };
  }
  // supersets (Hevy's superset id): steps j and j + 1 of a workout done as a superset. Each exercise keeps its own step.
  function flSS(w, j) { return !!(w.ss[j] && w.ss[j] === w.ss[j + 1]); }
  // how settled the order is, described (not advice): by how many different full orders there are per workout
  var FLOW_VERDICT = { set: 'mostly the same order each time', core: 'a core order, with some exercises moving around', varied: 'the order changes from workout to workout' };
  function flowVerdict(m) {
    var distinct = flTally(m.list.map(function (w) { return w.seq.join('\u0000'); })).length / m.n;
    return FLOW_VERDICT[distinct > 0.75 ? 'varied' : distinct > 0.45 ? 'core' : 'set'];
  }
  function flCap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  // a focus whose workouts are mostly one exercise (a run, a ride) has no order to follow
  function flowSingle(m) { return m.avgLen < 1.5; }
  function flowLine(f, m) {
    if (flowSingle(m)) { var t = flTally(m.list.map(function (w) { return w.seq[0]; }))[0]; return '**' + f + ':** one activity per workout, most often ' + flShort(t[0]) + ' (' + flPct(t[1], m.n) + ').'; }
    var r2 = m.route.slice(0, 2).map(function (x) { return flShort(x.name); });
    return '**' + f + ':** ' + flowVerdict(m) + (r2.length ? ', usually starting with ' + r2[0] : '') + '.';
  }

  function viewFlow(r) {
    var sec = h('section', { cls: 'flow' });
    els.view.appendChild(sec);
    var w = widthOf(sec);
    // one chart per flow focus in the range; a focus filter keeps the ones that include it (Push, Push + Pull, Full body)
    var foci = [];
    M.workouts.forEach(function (q) { var f = flowFocus(q); if (f && inR(q.d, r.start, r.end) && flowIncludes(f, state.focus) && foci.indexOf(f) < 0) foci.push(f); });
    var groups = foci.map(function (f) { return { f: f, m: flowModel(flowWorkouts(f, r.start, r.end), state.flowWarm) }; })
      .filter(function (g) { return g.m.n > 0; }).sort(function (a, b) { return (b.f === state.focus) - (a.f === state.focus) || b.m.n - a.m.n; });
    var ok = groups.filter(function (g) { return g.m.n >= FLOW_MIN; }), few = groups.filter(function (g) { return g.m.n < FLOW_MIN; });
    var names = ok.map(function (g) { return g.f; });
    if (names.length && names.indexOf(state.flowPick) < 0) state.flowPick = names[0];
    // one focus at a time (owner, 21 Dec): the picker, then the stretching & cardio switch on its right
    sec.appendChild(chartTitle('Q5', 'Do I train in a set ', 'order', '?'));
    sec.appendChild(h('div', { cls: 'ctl-bar tight fl-ctl' }, [
      ok.length > 1 ? h('div', { cls: 'scroll-x fl-pick' }, segControl('Workout focus to show', ok.map(function (g) { return [g.f, g.f + ' · ' + g.m.n]; }), state.flowPick, function (v) { state.flowPick = v; })) : null,
      toggleControl('Stretching & cardio', null, state.flowWarm, function (v) { state.flowWarm = v; }),
      // every exercise is named by default (owner, 21 Dec); this switch groups the rare ones at each step as "Other"
      toggleControl(h('span', null, [h('span', { cls: 'lbl-long', text: 'Group rare exercises' }), h('span', { cls: 'lbl-short', text: 'Group rare' })]), null, state.flowGroup, function (v) { state.flowGroup = v; })]));
    var inRange = M.workouts.some(function (q) { return inR(q.d, r.start, r.end) && fw(q); });
    if (!ok.length) {
      var msg = !inRange ? 'No workouts in this range.'
        : !groups.length ? (!state.flowWarm && foci.length ? 'No lifts in this range: stretching and cardio are hidden. Switch them on above to see their order.'
          : state.focus !== 'all' ? 'No workout in this range has ' + state.focus + ' as its focus. Workouts with some ' + state.focus + ' work in them are drawn under their main focus: pick All workouts to see them.'
          : 'None of these workouts has a focus to follow: flow is drawn per focus (Push, Pull, Legs, Core, Cardio), and these are logged as Other.')
        : 'Your usual route appears after about ' + FLOW_MIN + ' workouts of the same focus. So far in this range: ' +
          groups.map(function (g) { return g.f + ' (' + g.m.n + ')'; }).join(', ') + '.';
      sec.appendChild(h('p', { cls: 'fl-empty', text: msg }));
      return msg;
    }
    var cur = ok[names.indexOf(state.flowPick)];
    sec.appendChild(flowSingle(cur.m) ? flowSingleSection(cur.f, cur.m) : flowSection(cur.f, cur.m, r, w));
    if (few.length) sec.appendChild(h('p', { cls: 'note fl-few', text: 'Not drawn yet: ' + few.map(function (g) { return g.f + ' (' + g.m.n + ' workout' + (g.m.n === 1 ? '' : 's') + ')'; }).join(', ') +
      '. A focus needs about ' + FLOW_MIN + ' workouts in the range.' }));
    // the takeaway sums up every focus, so the others are a glance away
    return ok.slice(0, 4).map(function (g) { return flowLine(g.f, g.m); }).join('\n');
  }

  // workouts of one activity each (runs, rides): the share of each, in place of a flow with one column
  function flowSingleSection(f, m) {
    var t = flTally(m.list.map(function (w) { return w.seq[0]; }));
    return h('div', { cls: 'fl-focus' }, [
      h('p', { cls: 'fl-take' }, [h('b', { text: f }), ' · ' + m.n + ' workout' + (m.n === 1 ? '' : 's') + ': most are a single activity, so there’s no exercise order to follow. They were ',
        t.slice(0, 4).map(function (x, i, arr) { return [i ? (i === arr.length - 1 ? ' and ' : ', ') : '', h('b', { text: flShort(x[0]) }), ' ' + flPct(x[1], m.n) + ' (' + x[1] + ')']; }), '.'])]);
  }

  // last 3 months of the range vs the rest of it, by each period's own most common first two lifts (a new routine
  // shows as a new start, not as "switching it up"). A badge beside the usual start, its numbers in the tip.
  function flowTrend(m, r) {
    var cut = r.end - 91;
    var now = m.list.filter(function (w) { return w.d > cut; }), then = m.list.filter(function (w) { return w.d <= cut; });
    if (now.length < 5 || then.length < 5) return null;
    var two = function (w) { return w.seq.length > 1 ? w.seq[0] + '\u0000' + w.seq[1] : null; };
    var topOf = function (ws) { var t = flTally(ws.map(two).filter(Boolean))[0]; return t ? { key: t[0], n: t[1], share: t[1] / ws.length } : null; };
    var nm = function (k) { return k.split('\u0000').map(flShort).join(' → '); };
    var tn = topOf(now), tt = topOf(then);
    if (!tn || !tt) return null;
    var badge = function (text, body) { return explain(h('span', { cls: 'fl-badge', text: text }), 'Last 3 months', body); };
    if (tn.key !== tt.key) return tn.share >= 0.4 ? badge('New start lately', 'Most workouts started ' + nm(tn.key) + ' (' + tn.n + ' of ' + now.length + '), not ' + nm(tt.key) + ' as before.') : null;
    var pn = Math.round(100 * tn.share), pt = Math.round(100 * tt.share);
    if (Math.abs(pn - pt) < 10) return null;
    return badge(pn > pt ? 'Settling lately' : 'Varying more lately', pn + '% of workouts started ' + nm(tn.key) + ', ' + (pn > pt ? 'up' : 'down') + ' from ' + pt + '% before.');
  }

  // Text kept short (critique, 21 Dec: the page had 3–4 times the words of the others): the summary up top carries the
  // verdict, a subtitle the usual start, and how to read the chart sits in a tip.
  function flowSection(f, m, r, width) {
    var box = h('div', { cls: 'fl-focus' });
    box.appendChild(chartTitle('Q5', 'How do my ' + f + ' workouts ', 'flow', '?'));
    if (!m.route.length) {
      box.appendChild(h('p', { cls: 'fl-sub', text: m.n + ' workouts · no usual start yet' }));
    } else {
      var r3 = m.route.slice(0, 3);
      box.appendChild(h('p', { cls: 'fl-sub' }, ['Usual start: ', h('span', { cls: 'fl-route', text: r3.map(function (x) { return flShort(x.name); }).join(' → ') }),
        ' · ' + r3[r3.length - 1].n + ' of ' + m.n + ' workouts', flowTrend(m, r) ? ' ' : null, flowTrend(m, r)]));
    }
    var hint = h('span', { cls: 'fl-scrollhint', text: ' Scroll sideways for later steps →', hidden: true });
    box.appendChild(h('p', { cls: 'note' }, [explain(h('span', { text: 'How to read it' }), 'How to read it',
      'Each column is a step: 1st exercise, 2nd… Band width is the number of workouts. ' + (state.flowGroup ? '“Other” groups the exercises done at a step in fewer than ' + m.min + ' workouts.'
      : 'A bar too thin for a label names its exercise on hover; “Group rare exercises” gathers those done at a step in fewer than ' + m.min + ' workouts into “Other”.') + ' A bar taller than the bands leaving it: some workouts finished there.'), ' · Tap an exercise to trace its workouts; tap again to let go.', hint]));
    var anySS = m.list.some(function (w) { return w.seq.some(function (x, j) { return j < m.steps - 1 && flSS(w, j); }); });
    box.appendChild(legend([{ color: 'var(--good)', label: 'Your usual route' }, { color: 'var(--context)', label: 'Every other path' }, anySS ? { shape: 'dotted', color: 'var(--text)', label: 'Superset' } : null].filter(Boolean)));
    var sk = flowSankey(m, f, width);
    box.appendChild(sk);
    var edge = function () { var can = sk.scrollWidth > sk.clientWidth + 1; hint.hidden = !can; if (can) sk.setAttribute('tabindex', '0'); scrollEdges(sk); };
    sk.addEventListener('scroll', edge, { passive: true });
    requestAnimationFrame(edge);
    // one line under the chart: what flow follows, and what's left out
    box.appendChild(h('p', { cls: 'note fl-about', text: 'Order as logged in Hevy (reorder it there if it’s off)' + (state.flowWarm ? '.' : ' · stretching & cardio hidden.') }));
    box.appendChild(chartTitle('Q5', 'Where does each exercise usually ', 'sit', '?'));
    box.appendChild(legend([{ color: 'var(--good)', label: 'Usual step' }, { color: 'color-mix(in srgb, var(--good) 35%, transparent)', label: 'Other steps, sized by how often' }, m.route.length ? { shape: 'line', color: 'var(--good)', label: 'On your usual route' } : null].filter(Boolean)));
    box.appendChild(flowOrder(m));
    return box;
  }

  function flowSankey(m, f, avail) {
    var phone = avail < 640, c;
    var cols = [];
    for (c = 0; c < m.steps; c++) {
      cols.push(flTally(m.list.map(function (w) { return w.path[c]; }).filter(Boolean)).map(function (e) { return { name: e[0], v: e[1], c: c }; }));
    }
    var maxCol = Math.max.apply(null, cols.map(function (col) { return col.length; }));
    // spacing: a clear band between nodes, room above the first node for the step headings, labels set off the bar
    // a busy column (many exercises at one step, every one named) gets tighter gaps, and the chart grows to fit its
    // tallest column, so the scale stays positive and no bar spills below the chart (code review, 21 Dec)
    var top = 36, bot = 10, nodeW = 10, pad = maxCol > 20 ? 6 : phone ? 14 : 16, tail = phone ? 130 : 190, lblOff = 7;
    var H = Math.round(Math.max(phone ? 340 : 400, Math.min(720, Math.max(m.n * 6, maxCol * 34)) + top + bot,
      top + bot + pad * (maxCol - 1) + 2 * maxCol + 160));
    var gap = Math.max(phone ? 140 : 200, (avail - tail - nodeW - 4) / Math.max(1, m.steps - 1));
    var W = Math.ceil(2 + (m.steps - 1) * gap + nodeW + tail);
    var colX = function (j) { return 2 + j * gap; }, labelW = gap - nodeW - lblOff - 14;
    var k = Math.min.apply(null, cols.map(function (col) {
      var tot = col.reduce(function (a, d) { return a + d.v; }, 0);
      return tot ? (H - top - bot - pad * (col.length - 1) - 2 * col.length) / tot : Infinity;  // 2px each: the bars' minimum height
    }));
    if (!isFinite(k)) k = 1;
    var node = {};
    var place = function (col) { var y = top; col.forEach(function (d) { d.y = y; d.h = Math.max(2, d.v * k); y += d.h + pad; node[d.c + '|' + d.name] = d; }); };
    // order: 1st column by size; later columns by the average height of the workouts feeding them (barycentre),
    // which keeps bands from crossing. Two sweeps; "Other" always at the bottom.
    var otherLast = function (a, b) { return (a.name === 'Other') - (b.name === 'Other'); };
    var bary = function (j, nb) {
      cols[j].forEach(function (d) {
        var ws = m.list.filter(function (w) { return w.path[j] === d.name && w.path[nb]; });
        d.bc = ws.length ? ws.reduce(function (a, w) { return a + node[nb + '|' + w.path[nb]].y; }, 0) / ws.length : (nb < j ? 0 : 1e6);
      });
      cols[j].sort(function (a, b) { return otherLast(a, b) || a.bc - b.bc; });
      place(cols[j]);
    };
    cols[0].sort(function (a, b) { return otherLast(a, b) || b.v - a.v; }); place(cols[0]);
    for (var pass = 0; pass < 2; pass++) {
      for (c = 1; c < m.steps; c++) bary(c, c - 1);
      if (pass === 0) for (c = m.steps - 2; c >= 0; c--) bary(c, c + 1);
    }
    var all = [].concat.apply([], cols);
    all.forEach(function (d) { d.out = d.y; d.in = d.y; });
    var L = {};
    m.list.forEach(function (w) {
      for (var j = 0; j < w.path.length - 1; j++) {
        var key = j + '|' + w.path[j] + '|' + w.path[j + 1];
        (L[key] || (L[key] = { c: j, a: w.path[j], b: w.path[j + 1], ws: [] })).ws.push(w);
      }
    });
    var links = Object.keys(L).map(function (key) { return L[key]; });
    var S = function (l) { return node[l.c + '|' + l.a]; }, T = function (l) { return node[(l.c + 1) + '|' + l.b]; };
    links.sort(function (p, q) { return S(p).y - S(q).y || T(p).y - T(q).y; }).forEach(function (l) { l.w = l.ws.length * k; l.y0 = S(l).out; S(l).out += l.w; });
    links.sort(function (p, q) { return T(p).y - T(q).y || S(p).y - S(q).y; }).forEach(function (l) { l.y1 = T(l).in; T(l).in += l.w; });

    var svg = s('svg', { cls: 'fl-sankey' + (phone ? ' sparse' : ''), width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img',
      'aria-label': 'Flow of exercise order across ' + m.n + ' ' + f + ' workouts.' + (m.route.length ? ' Usual route: ' + m.route.map(function (x) { return x.name; }).join(', then ') + '.' : '') });
    for (c = 0; c < m.steps; c++) svg.appendChild(s('text', { cls: 'col', x: colX(c), y: 14, text: flOrd(c + 1) }));
    var gLinks = s('g'), gHi = s('g'), gSS = s('g', { 'pointer-events': 'none' }), gNodes = s('g');
    svg.appendChild(gLinks); svg.appendChild(gHi); svg.appendChild(gSS); svg.appendChild(gNodes);
    var bez = function (x0, y0, x1, y1) { var mx = (x0 + x1) / 2; return 'M' + x0 + ',' + y0 + 'C' + mx + ',' + y0 + ' ' + mx + ',' + y1 + ' ' + x1 + ',' + y1; };
    links.forEach(function (l) {
      var p = s('path', { cls: 'link base', d: bez(colX(l.c) + nodeW, l.y0 + l.w / 2, colX(l.c + 1), l.y1 + l.w / 2), style: 'stroke-width:' + Math.max(1.5, l.w) + 'px' });
      // a superset joins its two lifts: a dotted line along the part of the band done as one
      l.ssN = l.ws.filter(function (w) { return flSS(w, l.c); }).length;
      if (l.ssN) {
        var sw = l.ssN * k;
        gSS.appendChild(s('path', { cls: 'ssl', d: bez(colX(l.c) + nodeW, l.y0 + sw / 2, colX(l.c + 1), l.y1 + sw / 2) }));
      }
      p.addEventListener('mousemove', function (ev) { showTip(ev, flOrd(l.c + 1) + ' → ' + flOrd(l.c + 2), l.a + ' → ' + l.b, l.ws.length + ' workouts (' + flPct(l.ws.length, m.n) + ')' + (l.ssN ? ' · ' + (l.ssN === l.ws.length ? 'all' : l.ssN) + ' as a superset' : '')); });
      p.addEventListener('mouseleave', hideTip);
      gLinks.appendChild(p);
    });
    // highlight a set of workouts: each band drawn at the share of it those workouts make up
    var onRoute = {};
    m.route.forEach(function (x, j) { onRoute[j + '|' + x.name] = true; });
    var routeWs = [], fl = m.list;
    m.route.forEach(function (x, j) { fl = fl.filter(function (w) { return w.path[j] === x.name; }); routeWs.push(fl); });
    var labels = [];
    var highlight = function (pick, lit) {
      gHi.textContent = '';
      var near = [];
      links.forEach(function (l) {
        var sub = l.ws.filter(function (w) { return pick(w, l); }).length;
        if (!sub) return;
        near.push(S(l), T(l));
        var bw = sub * k;
        gHi.appendChild(s('path', { cls: 'hi', d: bez(colX(l.c) + nodeW, l.y0 + bw / 2, colX(l.c + 1), l.y1 + bw / 2), 'pointer-events': 'none', style: 'stroke-width:' + Math.max(1.5, bw) + 'px' }));
      });
      labels.forEach(function (x) { var on = !!lit(x[1]); x[0].classList.toggle('on', on); x[0].classList.toggle('near', on || near.indexOf(x[1]) >= 0); });
    };
    var showRoute = function () {
      svg.classList.remove('tracing');
      highlight(function (w, l) { return l.c + 1 < m.route.length && routeWs[l.c + 1].indexOf(w) >= 0; }, function (d) { return onRoute[d.c + '|' + d.name]; });
    };
    var trace = function (d) { svg.classList.add('tracing'); highlight(function (w) { return w.path[d.c] === d.name; }, function (x) { return x === d; }); };
    var pinned = null;
    all.forEach(function (d) {
      var isR = onRoute[d.c + '|' + d.name], isO = d.name === 'Other';
      var ended = m.list.filter(function (w) { return w.path[d.c] === d.name && w.seq.length === d.c + 1; }).length;
      var tipOf = function () {
        if (isO) {
          var ot = m.other[d.c];
          return ['Other: less common at the ' + flOrd(d.c + 1) + ' step', d.v + ' workouts, ' + ot.length + ' exercise' + (ot.length === 1 ? '' : 's'),
            ot.slice(0, 5).map(function (x) { return flShort(x[0]) + ' (' + x[1] + ')'; }).join(', ') + (ot.length > 5 ? ', and ' + (ot.length - 5) + ' more' : '')];
        }
        var mates = flTally([].concat.apply([], m.list.filter(function (w) { return w.path[d.c] === d.name; }).map(function (w) {
          return [d.c > 0 && flSS(w, d.c - 1) ? w.seq[d.c - 1] : null, flSS(w, d.c) ? w.seq[d.c + 1] : null].filter(Boolean); })));
        var ssTxt = mates.length ? 'Superset with ' + mates.slice(0, 2).map(function (x) { return flShort(x[0]) + ' (' + x[1] + ')'; }).join(', ') : null;
        return [d.name, flOrd(d.c + 1) + ' exercise in ' + d.v + ' of ' + m.n + ' workouts (' + flPct(d.v, m.n) + ')', [ended ? ended + ' finished here' : null, ssTxt].filter(Boolean).join(' · ') || null];
      };
      var g = s('g', { cls: 'node', tabindex: '0', role: 'button', 'aria-label': tipOf().filter(Boolean).join(', ') + '. Select to trace these workouts.' });
      g.appendChild(s('rect', { cls: 'bar' + (isR ? ' rnode' : isO ? ' onode' : ''), x: colX(d.c), y: d.y, width: nodeW, height: d.h, rx: 2 }));
      if (d.h >= 12 || isR) {
        var room = d.c === m.steps - 1 ? tail - lblOff - 8 : labelW;
        var t = s('text', { x: colX(d.c) + nodeW + lblOff, y: d.y + Math.min(d.h / 2, 14) + 4, text: fitText([flShort(d.name)], 12, room) });
        if (!isR) t.classList.add('opt');
        if (isO) t.classList.add('other');
        g.appendChild(t);
        labels.push([t, d]);
      }
      g.appendChild(s('rect', { x: colX(d.c) - 6, y: d.y - 3, width: nodeW + 12, height: Math.max(d.h + 6, 14), style: 'fill:transparent' }));
      var tipNow = function (ev) { var tt = tipOf(); showTip(ev, tt[0], tt[1], isO ? tt[2] : [tt[2], 'Highlighted: where those workouts came from and went'].filter(Boolean).join(' · ')); };
      var toggle = function (ev) { ev.stopPropagation(); pinned = pinned === d ? null : d; if (pinned) { trace(d); tipNow(ev); } else { showRoute(); hideTip(); } };
      g.addEventListener('mouseenter', function () { if (!pinned) trace(d); });
      g.addEventListener('mousemove', tipNow);
      g.addEventListener('mouseleave', function () { if (pinned) trace(pinned); else showRoute(); hideTip(); });
      g.addEventListener('focus', function (ev) { if (!pinned) trace(d); tipNow(ev); });
      g.addEventListener('blur', function () { if (pinned) trace(pinned); else showRoute(); hideTip(); });
      g.addEventListener('click', toggle);
      g.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(ev); } });
      gNodes.appendChild(g);
    });
    svg.addEventListener('click', function () { pinned = null; showRoute(); hideTip(); });
    showRoute();
    return h('div', { cls: 'scroll-x fl-scroll', 'aria-label': 'Workout flow chart for ' + f + ', scrolls sideways' }, svg);
  }

  // where each exercise usually sits: one row per exercise, a dot per step sized by how often it was there
  function flowOrder(m) {
    var rows = Object.keys(m.ex).map(function (k) { return m.ex[k]; }).filter(function (e) { return e.n >= Math.max(3, m.n * 0.12); })
      .sort(function (a, b) { return a.mode - b.mode || a.mean - b.mean; });
    if (!rows.length) return h('p', { cls: 'note', text: 'No exercise is in enough of these workouts yet.' });
    var S = Math.min(9, Math.max.apply(null, rows.map(function (e) { return Math.max.apply(null, e.pos); })));
    var cell = window.innerWidth < 480 ? 17 : 20, W = S * cell;
    var counts = rows.map(function (e) { return flTally(e.pos.map(function (p) { return Math.min(p, S); })); });
    var maxC = Math.max.apply(null, counts.map(function (t) { return t[0][1]; }));
    var head = s('svg', { width: W, height: 14, 'aria-hidden': 'true' });
    for (var i = 0; i < S; i++) head.appendChild(s('text', { cls: 'col', x: i * cell + cell / 2, y: 11, 'text-anchor': 'middle', text: (i + 1) + (i === S - 1 ? '+' : '') }));
    var tb = h('tbody'), onR = {};
    m.route.forEach(function (x) { onR[x.name] = true; });  // tie the rows to the Sankey's teal route (critique, 21 Dec)
    rows.forEach(function (e, j) {
      var svg = s('svg', { width: W, height: 20, role: 'img', 'aria-label': e.name + ': usually ' + flOrd(e.mode) });
      svg.appendChild(s('line', { x1: 0, x2: W, y1: 10, y2: 10, style: 'stroke:var(--rule)' }));
      counts[j].forEach(function (pc) {
        var p = +pc[0], usual = p === Math.min(e.mode, S);
        svg.appendChild(s('circle', { cx: (p - 1) * cell + cell / 2, cy: 10, r: (1.8 + 6.8 * Math.sqrt(pc[1] / maxC)).toFixed(1),
          style: 'fill:var(--good);fill-opacity:' + (usual ? 1 : 0.32) }, s('title', { text: e.name + ': ' + flOrd(p) + (p === S ? ' or later' : '') + ' in ' + pc[1] + ' workouts' })));
      });
      tb.appendChild(h('tr', null, [h('td', { cls: 'n' + (onR[e.name] ? ' on-route' : ''), title: e.name + (onR[e.name] ? ': on your usual route' : ''), text: flShort(e.name) }), h('td', { cls: 'u', text: flOrd(e.mode) }), h('td', { cls: 'd' }, svg), h('td', { cls: 'p', text: flPct(e.n, m.n) })]));
    });
    return h('div', { cls: 'scroll-x' }, h('table', { cls: 'fl-order' }, [
      h('thead', null, h('tr', null, [h('th', { text: 'Exercise' }), h('th', { text: 'Usual' }), h('th', null, ['Step in workout', h('br'), head]), h('th', { cls: 'p' }, ['% of', h('br'), 'workouts'])])),
      tb]));
  }

  // Workout detail: this workout's order beside the usual route of its focus, step by step, over the workouts of
  // that focus in the current date range (owner's choice). Nothing when the focus has no usual route there.
  function flowCompare(w) {
    var f = flowFocus(w);
    if (!f) return null;
    var r = getRange(), m = flowModel(flowWorkouts(f, r.start, r.end), false);
    if (m.n < FLOW_MIN || m.route.length < 2 || flowSingle(m)) return null;
    var mineE = flowSeq(w).filter(function (e) { return e.lift; }), mine = mineE.map(function (e) { return e.name; });
    var mw = { ss: mineE.map(function (e) { return e.ss; }) }, anySS = false;
    if (!mine.length) return null;
    var route = m.route.map(function (x) { return x.name; }), len = route.length, same = 0;
    while (same < Math.min(len, mine.length) && mine[same] === route[same]) same++;
    var lifts = function (n) { return n + ' lift' + (n === 1 ? '' : 's'); };
    var say = same === 0 ? 'A different start from usual.'
      : same === len ? (mine.length > len ? 'Your usual order for the first ' + lifts(len) + ', then ' + (mine.length - len) + ' more.' : 'Your usual order.')
      : same === mine.length ? 'Your usual order, for the ' + lifts(same) + ' you did.'
      : 'Your usual start for ' + lifts(same) + ', then a different order.';
    var tb = h('tbody');
    for (var i = 0; i < Math.max(len, mine.length); i++) {
      var hit = route[i] && route[i] === mine[i];
      var up = i > 0 && flSS(mw, i - 1), dn = flSS(mw, i), mate = up ? mine[i - 1] : dn ? mine[i + 1] : null;
      if (mate) anySS = true;
      tb.appendChild(h('tr', null, [h('td', { cls: 'st', text: flOrd(i + 1) }),
        h('td', null, route[i] ? h('span', { cls: 'fl-chip', title: route[i], text: flShort(route[i]) }) : null),
        h('td', { cls: 'ssc' + (up ? ' ss-up' : '') + (dn ? ' ss-dn' : '') }, mine[i] ? h('span', { cls: 'fl-chip' + (hit ? ' hit' : ''), title: mine[i] + (hit ? ': as usual' : '') + (mate ? '. Superset with ' + mate : ''), text: flShort(mine[i]) }) : null)]));
    }
    return h('section', { cls: 'fl-cmp' }, [
      h('h3', { cls: 'ctitle', text: 'Exercise order vs your usual' }),
      h('p', { cls: 'fl-cmp-say' }, [h('b', { text: say }), ' ', h('button', { cls: 'linkish', type: 'button', text: 'See your flow →', onclick: function () { closeDetail(); state.flowPick = f; if (!flowIncludes(f, state.focus)) state.focus = 'all'; goView('flow'); } })]),
      h('div', { cls: 'scroll-x' }, h('table', { cls: 'fl-cmp-t' }, [h('thead', null, h('tr', null, [h('th', { text: 'Step' }), h('th', { text: 'Usual' }), h('th', { text: 'This workout' })])), tb])),
      h('p', { cls: 'note', text: 'Usual: the most common order across your ' + m.n + ' ' + f + ' workouts in the selected range. A lift in its usual step is highlighted' + (anySS ? '; a bracket joins a superset' : '') + '. Stretching and cardio are left out.' })
    ]);
  }

  // ======================================================================== STRENGTH (Q1)
  // after opening an exercise, bring its ladder row (or the detail above the ladder) to the top of the
  // screen: on phones the header and filters fill most of the first screen
  function scrollToStrengthTop() {
    var el = document.getElementById('ex-open') || document.getElementById('strength-top');
    if (!el) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 8), behavior: reduce ? 'auto' : 'smooth' });
  }
  function viewStrength(r) {
    var met = SM(), isTop = met.id === 'top';
    var rowsAll = M.exList.map(function (ex) { return exInRange(ex, r, met); }).filter(Boolean);
    var withE1 = rowsAll.filter(function (x) { return x.se.length; });
    withE1.sort(function (a, b) {
      // % change, like the Overview, so a machine lift's big kg numbers don't outrank a dumbbell lift's
      var ca = a.pct === null ? -1e9 : a.pct, cb = b.pct === null ? -1e9 : b.pct;
      return cb - ca || b.se.length - a.se.length;
    });
    // pickList (once the picker's options) lists exercises done in workouts of the chosen focus (all-time, not limited to the date range),
    // most sessions in that focus first. Changing focus resets the selection to the top of the new list
    // (an exercise done once in that focus is a poor default); a missing selection does too.
    var pickList = M.exList.map(function (e) { return { e: e, n: e.sessions.concat(e.bw).filter(function (x) { return fw(M.wById[x.wid]); }).length }; })
      .filter(function (p) { return p.n; }).sort(function (a, b) { return b.n - a.n; });
    // (a reset closes the open detail: the new default wasn't asked for)
    if (state.exFocus !== state.focus || !pickList.some(function (p) { return p.e.id === state.exercise; })) {
      state.exercise = pickList.length ? pickList[0].e.id : M.mostLogged;
      state.exOpen = false;
    }
    state.exFocus = state.focus;
    // thin data: nothing to compare in this range (see strengthRows)
    var bw = bwRows(r).sort(byGain);
    var canCmp = withE1.some(function (x) { return x.pct !== null; }) || bw.some(function (x) { return x.pct !== null; });
    var alt = canCmp ? null : rangeToCompare(r);
    var baseline = !canCmp && !alt && withE1.length + bw.length > 0;
    var selRow = !baseline && !state.exBw && withE1.some(function (it) { return it.ex.id === state.exercise; });
    var selBw = !baseline && state.exBw && bw.some(function (it) { return it.ex.id === state.exercise; });

    // Ladder first (overview), and an exercise's detail opens under its own row (detail). The "Open any
    // exercise" picker was removed on 14 Dec 2026: the rows are the way in. An exercise opened from elsewhere
    // that isn't in the ladder still opens its detail above the ladder.
    var ladderTitle = chartTitle('Q1', 'Am I getting ', 'stronger', '? Exercise ladder');
    ladderTitle.id = 'strength-top';
    els.view.appendChild(ladderTitle);
    if (alt) els.view.appendChild(h('div', { cls: 'range-hint' }, [h('p', { cls: 'note', text: withE1.length + bw.length ? 'Nothing was logged twice in this range, so there is no change to show yet. A longer range has some:' : 'No strength sets in this range. A longer range has some:' }), rangeButton(alt)]));
    // the measure switch (I-67): weighted lifts only, so it shows when there are some
    if (withE1.length) els.view.appendChild(h('div', { cls: 'ctl-bar' }, segControl('Strength measure', [['e1rm', 'Est. 1RM'], ['vol', 'Best set volume'], ['top', 'Top weight']], state.strMetric,
      setStrMetric)));
    if (baseline) {
      els.view.appendChild(h('p', { cls: 'note', text: BASELINE_NOTE + (met.id === 'e1rm' ? ' Est. 1RM is worked out ' + (CFG.e1rm === 'hevy' ? 'as Hevy does it' : 'with the ' + e1rmLabel() + ' formula') + ', from the best set of each session.' : '') }));
    } else if (!withE1.length && bw.length) {
      els.view.appendChild(h('p', { cls: 'note', text: 'No lifts with added weight in this range, so these are bodyweight moves and holds. One row per exercise, biggest gain in % first. Each session counts its best set: the most reps, or the longest hold.' }));
    } else {
      var about = met.id === 'e1rm' ? 'Est. 1RM (' + e1rmLabel() + (CFG.e1rm === 'hevy' ? '’s table' : ' formula') + ', set in Settings) is an estimate and gets less reliable above about 12 reps.'
        : met.id === 'top' ? 'Top weight is the heaviest working set of each session, at any reps.'
        : 'Best set volume is the biggest weight × reps of one working set in each session, at any reps, so more reps at the same weight count as a gain. The Top weight column shows whether the load went up too.';
      // a one-line note, with the method behind a toggle so the ladder starts sooner (I-59)
      var nOpen = !!state.ladderNoteOpen;
      var nBtn = h('button', { type: 'button', cls: 'linkish note-more', 'aria-expanded': String(nOpen), text: nOpen ? 'Less' : 'How it’s worked out',
        onclick: function () { state.ladderNoteOpen = !state.ladderNoteOpen; render(); } });
      els.view.appendChild(h('p', { cls: 'note ladder-note' }, [groupsFor(withE1) ? 'One row per exercise, grouped by muscle group, then sorted within each group. ' : 'One row per exercise, biggest ' + met.long + ' gain in % first, biggest drops at the bottom. ', nBtn]));
      if (nOpen) els.view.appendChild(h('p', { cls: 'note ladder-note-more', text: 'Click a column title to sort by it. Change compares the best of the first two sessions in the range with the best of the last two (first and latest with 2 or 3). ' + about + ' With fewer than ' + ROLL + ' sessions in the range, the trend line joins the sessions instead of averaging them. PRs count new all-time bests in est. 1RM, heaviest weight or best set volume, once per session, whichever measure is shown.' }));
      if (withE1.length) els.view.appendChild(h('div', { cls: 'ladder-tools' }, [h('p', { cls: 'ladder-hint' }, [h('span', { cls: 'chev', 'aria-hidden': 'true', text: '▸' }), h('span', { cls: 'lbl-long', text: 'Click any row to open that exercise’s full history, PRs and sessions.' }), h('span', { cls: 'lbl-short', text: 'Tap a row for its history and PRs' })]), h('div', { cls: 'ladder-ctls' }, [groupSlot(canGroup(withE1)), sortControl('lift')])]));
    }
    function detailBox(id) {
      var box = h('section', { cls: 'ex-detail', id: id });
      var close = h('button', { cls: 'close ex-close', 'aria-label': 'Close the exercise detail', text: '×', onclick: function (ev) { ev.stopPropagation(); state.exOpen = false; render(); } });
      box.appendChild(close);
      return box;
    }
    if (state.exOpen && !selRow && !selBw) {
      var loose = detailBox('ex-open');
      els.view.appendChild(loose);
      (state.exBw ? bwDetail : exerciseDetail)(loose, M.exercises[state.exercise], r);
    }

    if (baseline) append(els.view, baselineList(withE1.concat(bw), 0));
    var trendKey = [{ color: 'var(--context)', label: 'Session' }, { shape: 'line', color: 'var(--good)', label: ROLL + '-session avg' }, { shape: met.mark, color: 'var(--good)', label: met.prLabel }, { shape: 'dash', color: 'var(--text-muted)', label: 'Best' }];
    var table = h('table', { cls: 'ladder' });
    var thead = h('thead', null, h('tr', null, [
      h('th', { cls: 'left', 'aria-sort': ariaSort('lift', 'name') }, sortHead('lift', 'name', ['Exercise'])),
      h('th', { cls: 'col-cur', 'aria-sort': ariaSort('lift', 'current') }, [sortHead('lift', 'current', ['Current']), legend(['Latest session; change: best early → recent'])]),
      h('th', { cls: 'col-trend', 'aria-sort': ariaSort('lift', 'gain') }, [sortHead('lift', 'gain', [met.label + ' ', h('b', { text: 'trend' })]), legend(trendKey)]),
      isTop ? null : h('th', { cls: 'col-weight', 'aria-sort': ariaSort('lift', 'top') }, [sortHead('lift', 'top', ['Top ', h('b', { text: 'weight' })]), legend(['Top set', { shape: 'dash', color: 'var(--text-muted)', label: 'Heaviest' }, 'PR: set in this range'])]),
      h('th', { cls: 'col-best', 'aria-sort': ariaSort('lift', 'best') }, [sortHead('lift', 'best', ['All-time ', h('b', { text: 'best' })]), legend([met.label + ', any workout'])]),
      // PRs count est. 1RM and set volume records whichever measure is shown, so the columns say so (I-70)
      h('th', { cls: 'col-prs', 'aria-sort': ariaSort('lift', 'prs') }, [sortHead('lift', 'prs', ['PRs']), legend(['In range', { text: 'Any PR type', tip: 'prcols' }])]),  // I-122: a focusable definition, not a hover-only title
      h('th', { cls: 'col-last', 'aria-sort': ariaSort('lift', 'last') }, [sortHead('lift', 'last', ['Last ', h('b', { text: 'PR' })]), legend(['Any workout', { text: 'Any PR type', tip: 'prcols' }])])
    ]));
    var tbody = h('tbody'), ncol = isTop ? '6' : '7';
    table.appendChild(splitHead(thead)); table.appendChild(tbody);
    // phones hide the column legends, so the trend key gets its own line above the table (I-60)
    if (withE1.length && !baseline) append(els.view, [h('div', { cls: 'phone-key' }, legend(trendKey)), h('div', { cls: 'scroll-x ladder-wrap' }, table)]);
    var vw = widthOf(els.view, 900);  // without the view's padding
    // Phone/tablet/desktop follow the same window-width breakpoints as styles.css (which hides columns), not the
    // content width: at a 1024-1064px window the two disagreed and the desktop table overflowed.
    var phone = !window.matchMedia('(min-width: 768px)').matches, tablet = !phone && !window.matchMedia('(min-width: 1024px)').matches;
    var tw = phone ? Math.max(70, vw - 248) : Math.max(110, Math.min(240, Math.floor((vw - (tablet ? 340 : 540)) / (tablet ? 1 : 3))));  // 340/540 leave room for the row chevron
    // Default order (biggest gain first) shows LADDER_TOP rows until 'Show all': the top gains, then up to
    // LADDER_DROPS of the biggest drops at the bottom, so the takeaway's "N went down" can be seen (I-58). A gap row
    // between them says how many are hidden. Any other sort shows every row (I-36). The open exercise always shows.
    var sorted = sortRows(withE1, 'lift'), lst = sortOf('lift');
    var grouped = groupsFor(sorted) && !baseline;
    var cut = !baseline && !grouped && !state.ladderAll && lst.key === 'gain' && lst.dir === SORTS.gain.dir && sorted.length > LADDER_TOP;
    var keep = sorted;
    if (cut) {
      var drops = sorted.filter(function (it) { return it.pct !== null && it.pct < 0; });
      var head = sorted.slice(0, LADDER_TOP - Math.min(LADDER_DROPS, drops.length));
      var tail = drops.slice(-Math.min(LADDER_DROPS, drops.length));
      keep = sorted.filter(function (it) { return head.indexOf(it) >= 0 || tail.indexOf(it) >= 0 || (state.exOpen && !state.exBw && it.ex.id === state.exercise); });
    }
    var shown = baseline ? [] : keep;
    var showAllBtn = function (t) { return h('button', { type: 'button', cls: 'linkish', text: t, onclick: function (ev) { ev.stopPropagation(); state.ladderAll = true; render(); } }); };
    var addRow = function (it, i) {
      var ex = it.ex, open = state.exOpen && !state.exBw && ex.id === state.exercise;
      var tr = h('tr', { 'data-hl': ex.name, cls: (i % 2 ? 'alt' : '') + (open ? ' sel' : ''), tabindex: '0', 'aria-expanded': String(open), 'aria-label': ex.name + ', ' + met.long + ' ' + fKg(it.current) + ' ' + uOf(ex) });
      if (open) tr.id = 'ex-open';
      var go = function () { if (open) { state.exOpen = false; render(); return; } state.exercise = ex.id; state.exBw = false; state.exOpen = true; render(); scrollToStrengthTop(); };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
      var ch = it.change;
      append(tr, [
        h('td', null, h('div', { cls: 'ex-cell' }, [h('span', { cls: 'chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' }), exIcon(ex, 30), h('div', null, [h('div', { cls: 'ex-name', text: ex.base }), h('div', { cls: 'ex-sub', text: (ex.equip ? ex.equip + ' · ' : '') + it.se.length + ' session' + (it.se.length === 1 ? '' : 's') }, h('span', { cls: 'ex-mus', text: ' · ' + ex.muscle }))])])),
        h('td', { cls: 'col-cur kv' }, [h('div', { cls: 'big' }, [fKg(it.current), h('span', { cls: 'unit', text: uOf(ex) })]),
          h('div', { cls: 'delta ' + (ch > 0 ? 'up' : ch < 0 ? 'down' : '') , text: ch === null ? 'one session' : ch === 0 ? 'no change' : fPctKg(it) }),
          it.best ? h('div', { cls: 'delta pct-best' + (it.pctBest >= 99.95 ? ' up' : ''), text: fPctBest(it.pctBest) }) : null]),
        h('td', { cls: 'col-trend' }, miniTrend(ex, r, tw, 40, it.best, met)),  // I-106: 40 (was 46), denser rows
        isTop ? null : h('td', { cls: 'col-weight' }, miniStep(ex, r, tw, 40)),
        h('td', { cls: 'col-best kv' }, it.best ? [h('div', { cls: 'big' }, [fKg(met.v(it.best)), h('span', { cls: 'unit', text: uOf(ex) })]),
          h('div', { cls: 'ex-sub', text: fDate(it.best.d, it.best.d < M.today - 300) + ' · ' + fKg(met.set(it.best).kg) + ' × ' + met.set(it.best).reps })] : null),
        h('td', { cls: 'col-prs kv' }, h('div', { cls: 'big' + (it.prs ? '' : ' zero'), text: f0(it.prs) })),
        h('td', { cls: 'col-last kv' }, h('div', { cls: 'when' + (it.lastPr ? '' : ' muted'), text: it.lastPr ? fDate(it.lastPr.d, it.lastPr.d < M.today - 300) : noPrText(it), title: it.lastPr ? null : noPrTip(it) }))
      ]);
      tbody.appendChild(tr);
      if (open) {
        var box = detailBox(null);
        tbody.appendChild(h('tr', { cls: 'ex-expand' }, h('td', { colspan: ncol }, box)));
        exerciseDetail(box, ex, r);
      }
    };
    // I-106: exercises with one session in the range have no trend or change yet, so they gather in a last group,
    // folded by default ("Logged once"), instead of taking full rows in every muscle group. It opens by itself
    // when the exercise that is open is in it.
    if (grouped) {
      var onceRows = sorted.filter(function (it) { return it.change === null; });
      var groups = groupSplit(sorted.filter(function (it) { return it.change !== null; }));
      if (onceRows.length) {
        var onceKey = 'lift:' + ONCE_GROUP;
        if (state.grpClosed[onceKey] === undefined) state.grpClosed[onceKey] = true;
        if (onceRows.some(function (it) { return state.exOpen && !state.exBw && it.ex.id === state.exercise; })) state.grpClosed[onceKey] = false;
        groups.push({ g: ONCE_GROUP, rows: onceRows });
      }
      groups.forEach(function (G) {
        var gh = groupHead('lift', G, ncol, function (it) { return it.pctBest >= 99.95; });
        tbody.appendChild(gh.tr);
        if (!gh.closed) G.rows.forEach(addRow);
      });
    }
    else shown.forEach(function (it, i) {
      var gapN = i > 0 ? sorted.indexOf(it) - sorted.indexOf(shown[i - 1]) - 1 : 0;
      if (gapN > 0) tbody.appendChild(h('tr', { cls: 'ladder-gap' }, h('td', { colspan: ncol }, [h('span', { text: '⋯ ' + gapN + ' more exercise' + (gapN === 1 ? '' : 's') + (it.pct !== null && it.pct < 0 ? ' · biggest drops below · ' : ' · ') }), showAllBtn('Show all')])));
      addRow(it, i);
    });

    if (!grouped && !baseline && withE1.length > LADDER_TOP && (cut || state.ladderAll) && (lst.key === 'gain' && lst.dir === SORTS.gain.dir)) els.view.appendChild(h('div', { cls: 'ladder-more' }, h('button', { cls: 'pill', 'aria-expanded': String(state.ladderAll),
      text: state.ladderAll ? 'Show ' + LADDER_TOP + ' only' : 'Show all ' + withE1.length + ' exercises',
      onclick: function () { state.ladderAll = !state.ladderAll; render(); } })));

    // I-106: below the weighted lifts, bodyweight moves and holds fold away by default, like All-time bests, with
    // a count in the heading; they open by themselves when one of them is the open exercise
    if (!baseline && bw.length && withE1.length) {
      var bOpen = !!state.bwOpen || selBw;
      var bsec = h('details', { cls: 'more-sec bw-sec', open: bOpen });
      var bHint = function () { return bw.length + ' exercise' + (bw.length === 1 ? '' : 's') + ' · ' + (bsec.open ? 'hide' : 'show'); };
      bsec.appendChild(h('summary', null, [h('span', { cls: 'ctitle' }, ['Bodyweight moves and ', h('b', { text: 'holds' })]), h('span', { cls: 'more-hint', text: bHint() })]));
      els.view.appendChild(bsec);
      var bbody = h('div');
      bsec.appendChild(bbody);
      var realView = els.view;
      els.view = bbody;  // bwLadder builds into els.view
      try { bwLadder(bw, r, 'folded', phone ? Math.max(70, vw - 248) : tw, detailBox); } finally { els.view = realView; }
      bsec.addEventListener('toggle', function () {
        state.bwOpen = bsec.open; bsec.querySelector('.more-hint').textContent = bHint();
        if (bsec.open && !bOpen) render();  // its sparklines were measured while folded away
      });
    } else if (!baseline && bw.length) bwLadder(bw, r, false, phone ? Math.max(70, vw - 248) : tw, detailBox);

    // all-time bests table, folded away by default (Dec 2026 critique: it made Strength ~3,800px tall).
    // Bests review (19 Dec): one name per record (I-73), sortable, the newest BESTS_TOP until Show all, a find box,
    // bests set in the selected range shaded, units in the headers (I-74); bodyweight moves get their own table, and
    // phones show one record group at a time (I-75).
    var psec = h('details', { cls: 'more-sec', open: !!state.prOpen });
    els.view.appendChild(psec);
    var pbody = h('div');
    // Focus filter picks which exercises are listed (any done in a workout of that focus); the bests stay true all-time
    // PRs across every workout, so a PR is never hidden because it was set in a different focus. Date range is ignored.
    var liftRows = M.exList.filter(function (e) {
      return e.sessions.length && (state.focus === 'all' || e.sessions.some(function (x) { return fw(M.wById[x.wid]); }));
    }).map(function (e) {
      var bestE = e.sessions.reduce(function (m, x) { return !m || x.e1rm > m.e1rm ? x : m; }, null);
      var bestW = e.sessions.reduce(function (m, x) { return !m || x.top > m.top ? x : m; }, null);  // first to reach it
      var bestV = e.bestVolSe;  // the first session to reach the best set volume (I-35)
      return { e: e, bestE: bestE, bestW: bestW, bestV: bestV, last: Math.max(bestE.d, bestW.d, bestV ? bestV.d : 0) };
    });
    var bwBests = M.exList.filter(function (e) {
      return !e.sessions.length && e.bwBest && e.bw.some(function (x) { return fw(M.wById[x.wid]); });
    }).map(function (e) { return { e: e, bw: e.bwBest, last: e.bwBest.d }; });
    var pHint = function () { return (liftRows.length + bwBests.length) + ' exercises · ' + (psec.open ? 'hide' : 'show'); };
    psec.addEventListener('toggle', function () { state.prOpen = psec.open; psec.querySelector('.more-hint').textContent = pHint(); });
    var inRange = function (d) { return d >= r.start && d <= r.end; };
    var shortDate = function (d) { return fDate(d, d < M.today - 300); };
    var GRPS = [
      { id: 'e1rm', label: 'Est. 1RM', se: function (p) { return p.bestE; }, v: function (p) { return p.bestE.e1rm; }, set: function (p) { return p.bestE.best; } },
      { id: 'vol', label: 'Best set volume', se: function (p) { return p.bestV; }, v: function (p) { return p.bestV ? p.e.bestVol : null; }, set: function (p) { return p.bestV ? p.e.bestVolSet : null; } },
      { id: 'top', label: 'Heaviest weight', se: function (p) { return p.bestW; }, v: function (p) { return p.bestW.top; }, set: function (p) { return p.bestW.topSet; } }
    ];
    // I-79: below 1024px the table shows one record at a time, so "Newest best" follows that record's date;
    // on wider screens all three show, and the order is by the newest of them (and says so)
    var grpOn = state.strMetric || 'e1rm';  // the Record shown follows the Strength measure
    var oneRec = window.innerWidth < 1024, shownG = GRPS.filter(function (g) { return g.id === grpOn; })[0];
    var BEST_SORTS = { newest: [oneRec ? 'Newest best' : 'Newest best, any record', function (p) { if (!oneRec) return -p.last; var se = shownG.se(p); return se ? -se.d : Infinity; }], name: ['Name', function (p) { return p.e.name.toLowerCase(); }],
      e1rm: ['Est. 1RM', function (p) { return -p.bestE.e1rm; }], vol: ['Best set volume', function (p) { return p.bestV ? -p.e.bestVol : 0; }], top: ['Heaviest weight', function (p) { return -p.bestW.top; }] };
    var bs = BEST_SORTS[state.bestsSort] ? state.bestsSort : 'newest';
    var cmp = function (f) { return function (a, b) { var x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : a.e.name.localeCompare(b.e.name); }; };
    liftRows.sort(cmp(BEST_SORTS[bs][1]));
    bwBests.sort(cmp(bs === 'name' ? BEST_SORTS.name[1] : function (p) { return -p.last; }));
    pbody.appendChild(h('p', { cls: 'note', text: 'Each exercise’s all-time bests since ' + fMonthYear(M.dataStart) + '. A ● date in colour: set in the selected range (' + fDate(r.start, false) + ' – ' + fDate(r.end, false) + '). An exercise’s first session is its baseline, so a best can stand without a PR. Select a best for that workout.' }));
    if (state.focus !== 'all') pbody.appendChild(h('p', { cls: 'note', text: 'Exercises done in ' + state.focus + ' workouts. Bests are all-time, from any workout, and ignore the date range.' }));
    // tools: find, sort, and on phones which record to show
    var find = h('input', { type: 'search', cls: 'bests-find', placeholder: 'Find an exercise', 'aria-label': 'Find an exercise in the all-time bests', value: state.bestsFind || '' });
    var sortSel = h('select', { cls: 'sort-sel', 'aria-label': 'Sort the all-time bests',
      onchange: function () { state.bestsSort = sortSel.value; render(); } }, Object.keys(BEST_SORTS).map(function (k) { return h('option', { value: k, text: BEST_SORTS[k][0] }); }));
    sortSel.value = bs;
    pbody.appendChild(h('div', { cls: 'bests-tools' }, [find, h('div', { cls: 'ladder-ctls' }, [groupSlot(canGroup(liftRows) || canGroup(bwBests)), h('label', { cls: 'ladder-sort' }, [h('span', { cls: 'sort-lbl' }, 'Sort by '), sortSel])])]));
    if (liftRows.length) pbody.appendChild(h('div', { cls: 'ctl-bar tight phone-only' }, segControl('Strength measure', [['e1rm', 'Est. 1RM'], ['vol', 'Best set volume'], ['top', 'Top weight']], grpOn, setStrMetric)));
    var BESTS_TOP = 15;
    var cellsFor = function (p, g) {
      var se = g.se(p), v = g.v(p), set = g.set(p);
      if (!se || v === null) return [h('td', { cls: 'n muted g-start g-' + g.id, text: '–' }), h('td', { cls: 'g-' + g.id }), h('td', { cls: 'g-' + g.id })];
      var hit = inRange(se.d), c = ' g-' + g.id + (hit ? ' in-range' : '');
      var title = g.label + ' ' + fKg(v) + ' ' + uOf(p.e) + ': ' + fKg(set.kg) + ' × ' + set.reps + ', ' + fDate(se.d) + (hit ? ' (in the selected range)' : '');
      return [h('td', { cls: 'n g-start' + c, 'data-wid': se.wid, title: title }, h('b', { text: fKg(v) })),
        h('td', { cls: c.trim(), 'data-wid': se.wid, title: title, text: fKg(set.kg) + ' × ' + set.reps }),
        h('td', { cls: 'muted' + c, 'data-wid': se.wid, title: title, text: shortDate(se.d) })];
    };
    var rowClick = function (tr, wid) {
      var open = function (ev) { var c = ev && ev.target.closest ? ev.target.closest('td[data-wid]') : null; openDetail(c ? c.getAttribute('data-wid') : wid); };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
    };
    var ptb = h('tbody');
    var pt = h('table', { cls: 'data pr-table bests show-' + grpOn }, [
      h('thead', null, [
        h('tr', { cls: 'grp' }, [h('th', { rowspan: '2', text: 'Exercise' })].concat(GRPS.map(function (g) { return h('th', { colspan: '3', cls: 'g-start g-' + g.id, text: g.label + ' (' + WU + ')' }); }))),
        h('tr', null, [].concat.apply([], GRPS.map(function (g) { return [h('th', { cls: 'n g-start g-' + g.id, text: 'Best' }), h('th', { cls: 'g-' + g.id, text: 'Set' }), h('th', { cls: 'g-' + g.id, text: 'Date' })]; })))]),
      ptb]);
    // grouped by muscle group with the ladders' switch (I-76): a heading per group, sorted within it, every row shown
    var bGrouped = groupsFor(liftRows) || groupsFor(bwBests);
    var inGroups = function (rows, which, ncol, isNew, addRow) {
      (groupsFor(rows) ? groupSplit(rows) : [{ g: '', rows: rows }]).forEach(function (G) {
        var gh = G.g ? bestsGroupHead(which, G, ncol, G.rows.filter(isNew).length) : { closed: false };
        if (gh.tr) (which === 'best' ? ptb : bwb).appendChild(gh.tr);
        G.rows.forEach(function (p) { var tr = addRow(p); tr.setAttribute('data-g', G.g); if (gh.closed) tr.setAttribute('data-closed', ''); });
      });
    };
    var anyNew = function (p) { return GRPS.some(function (g) { var se = g.se(p); return se && inRange(se.d); }); };
    inGroups(liftRows, 'best', '10', anyNew, function (p) {
      var gOn = GRPS.filter(function (g) { return g.id === grpOn; })[0], vOn = gOn.se(p) ? gOn.v(p) : null;
      var tr = h('tr', { cls: 'click', tabindex: '0', 'data-name': p.e.name.toLowerCase(), 'aria-label': p.e.name + (vOn !== null ? ', ' + gOn.label + ' ' + fKg(vOn) + ' ' + uOf(p.e) : '') + '. Opens the workout' }, [h('td', null, h('span', { cls: 'ex-cell' }, [exIcon(p.e, 26), p.e.name]))].concat(cellsFor(p, GRPS[0]), cellsFor(p, GRPS[1]), cellsFor(p, GRPS[2])));
      rowClick(tr, (GRPS.filter(function (g) { return g.id === grpOn; })[0].se(p) || p.bestE).wid);
      ptb.appendChild(tr);
      return tr;
    });
    var bwTable = null, bwb = h('tbody');
    if (bwBests.length) {
      bwTable = h('table', { cls: 'data pr-table bests-bw' }, [h('thead', null, h('tr', null, [h('th', { text: 'Bodyweight move or hold' }), h('th', { cls: 'n', text: 'Best set' }), h('th', { text: 'Date' })])), bwb]);
      inGroups(bwBests, 'bestbw', '3', function (p) { return inRange(p.bw.d); }, function (p) {
        var hit = inRange(p.bw.d), c = hit ? ' in-range' : '';
        var tr = h('tr', { cls: 'click', tabindex: '0', 'data-name': p.e.name.toLowerCase(), title: hit ? 'Set in the selected range' : null, 'aria-label': p.e.name + ', best set ' + fBw(p.bw.value, p.bw.unit) + ', ' + fDate(p.bw.d) + '. Opens the workout' }, [
          h('td', null, h('span', { cls: 'ex-cell' }, [exIcon(p.e, 26), p.e.name])),
          h('td', { cls: 'n' + c }, h('b', { text: fBw(p.bw.value, p.bw.unit) })), h('td', { cls: 'muted' + c, text: shortDate(p.bw.d) })]);
        rowClick(tr, p.bw.wid);
        bwb.appendChild(tr);
        return tr;
      });
    }
    var moreBtn = h('button', { cls: 'pill', type: 'button' });
    var empty = h('p', { cls: 'note', hidden: true, text: 'No exercise matches.' });
    // show the first BESTS_TOP rows of each table until Show all; a search shows every match
    var applyRows = function () {
      var q = (state.bestsFind || '').trim().toLowerCase(), all = state.bestsAll || !!q || bGrouped, shown = 0, hidden = 0;
      [ptb, bwb].forEach(function (tb) {
        var n = 0, heads = {}, hit = {};
        [].forEach.call(tb.children, function (tr) {
          if (tr.classList.contains('bests-grp')) { heads[tr.getAttribute('data-g')] = tr; return; }
          var ok = !q || tr.getAttribute('data-name').indexOf(q) >= 0;
          if (ok) { n++; hit[tr.getAttribute('data-g')] = true; }
          var show = ok && (all || n <= BESTS_TOP) && !tr.hasAttribute('data-closed');
          tr.hidden = !show; if (show || (ok && tr.hasAttribute('data-closed'))) shown++; else if (ok) hidden++;
        });
        Object.keys(heads).forEach(function (g) { heads[g].hidden = !hit[g]; });  // a search hides groups with no match
      });
      if (bwTable) bwTable.parentElement.parentElement.hidden = ![].some.call(bwb.children, function (tr) { return !tr.hidden; });
      pt.parentElement.hidden = ![].some.call(ptb.children, function (tr) { return !tr.hidden; });
      empty.hidden = shown > 0;
      moreBtn.hidden = !!q || (!state.bestsAll && !hidden);
      moreBtn.textContent = state.bestsAll ? 'Show the newest ' + BESTS_TOP + ' only' : 'Show all ' + (liftRows.length + bwBests.length) + ' exercises';
      moreBtn.setAttribute('aria-expanded', String(!!state.bestsAll));
    };
    moreBtn.addEventListener('click', function () { state.bestsAll = !state.bestsAll; applyRows(); });
    find.addEventListener('input', function () { state.bestsFind = find.value; applyRows(); });
    pbody.appendChild(h('div', { cls: 'scroll-x ladder-wrap' }, pt));
    if (bwTable) pbody.appendChild(h('div', { cls: 'bests-bw-wrap' }, [h('h3', { cls: 'bests-sub', text: 'Bodyweight moves and holds' }), h('div', { cls: 'scroll-x ladder-wrap' }, bwTable)]));
    append(pbody, [empty, h('div', { cls: 'ladder-more' }, moreBtn)]);
    applyRows();
    psec.appendChild(h('summary', null, [h('span', { cls: 'ctitle' }, ['All-time ', h('b', { text: 'bests' }), ' per exercise']), h('span', { cls: 'more-hint', text: pHint() })]));
    psec.appendChild(pbody);

    var gains = withE1.filter(function (x) { return x.change > 0; }), drops = withE1.filter(function (x) { return x.change < 0; });
    var exs = function (n) { return '**' + n + '** exercise' + (n === 1 ? '' : 's'); };
    var nAll = withE1.length + bw.length;
    if (alt) return r.phrase + (nAll ? ': nothing was logged twice (' + exs(nAll) + ' once each), so there is no change to show yet.' : ': there are no strength sets.') + ' Try ' + alt.label + '.';
    if (!nAll) return r.phrase + ': there are no strength sets: no lifts with weight, and no bodyweight moves or holds.';
    if (baseline) return r.phrase + ': you logged ' + exs(nAll) + ', one session each: these are your starting points. Log one again to see whether it is going up.';
    var b = withE1[0], compared = withE1.filter(function (x) { return x.pct !== null; });
    var atBest = compared.filter(function (x) { return x.pctBest >= 99.95; }).length;
    var once = withE1.length - compared.length;
    // I-100: the change runs best early → best recent, so the sentence ends at the best recent value, as the
    // Overview card does ("+58% → 40 kg"); the latest session (the ladder's Current) could be lower
    var lifted = compared.length ? r.phrase + ': ' + exs(gains.length) + ' went up and **' + drops.length + '** went down in ' + met.lower + (once ? ' (' + once + ' more had one session, so no change yet)' : '') + '.' +
      (gains.length ? ' Biggest gain: **' + b.ex.name + '** ' + fPctKg(b) + ' to ' + fKg(b.recent) + ' ' + uOf(b.ex) + '.' : '') +
      ' **' + atBest + '** of ' + compared.length + ' are at their all-time best.' : '';
    // bodyweight moves and holds, by their best set
    var bwc = bw.filter(function (x) { return x.pct !== null; }), bwUp = bwc.filter(function (x) { return x.change > 0; }), bwDown = bwc.filter(function (x) { return x.change < 0; });
    var bwTxt = !bwc.length ? '' : (lifted ? ' Bodyweight moves and holds: ' + exs(bwUp.length) : r.phrase + ': ' + exs(bwUp.length)) + ' went up and **' + bwDown.length + '** went down in their best set (reps or hold time).' +
      (bwUp.length ? ' Biggest gain: **' + bwc[0].ex.name + '** ' + fBwChange(bwc[0]) + ' to ' + fBw(bwc[0].recent, bwc[0].unit) + '.' : '');
    return lifted + bwTxt;
  }

  // Bodyweight moves and holds (SetScape, 18 Dec 2026): a ladder like the est. 1RM one, by each session's best
  // set. Rows expand into the exercise's detail, like the est. 1RM ladder.
  function bwLadder(rows, r, below, tw, detailBox) {
    if (below) {
      if (below !== 'folded') els.view.appendChild(chartTitle('Q1', 'Bodyweight moves and ', 'holds', ''));
      els.view.appendChild(h('p', { cls: 'note', text: 'Exercises logged with no added weight, by each session’s best set: the most reps, or the longest hold. Select a row for its history.' }));
    }
    if (rows.length > 1) els.view.appendChild(h('div', { cls: 'ladder-tools' }, [h('span'), h('div', { cls: 'ladder-ctls' }, [below ? null : groupSlot(canGroup(rows)), sortControl('bw')])]));
    rows = sortRows(rows, 'bw');
    var bwKey = [{ color: 'var(--context)', label: 'Session' }, { shape: 'diamond', color: 'var(--good)', label: 'PR' }, { shape: 'dash', color: 'var(--text-muted)', label: 'Best' }];
    var table = h('table', { cls: 'ladder bw-ladder' });
    table.appendChild(splitHead(h('thead', null, h('tr', null, [
      h('th', { cls: 'left', 'aria-sort': ariaSort('bw', 'name') }, sortHead('bw', 'name', ['Exercise'])),
      h('th', { cls: 'col-cur' }, ['Current', legend(['Best set, latest session; change: best early → best recent'])]),
      h('th', { cls: 'col-trend', 'aria-sort': ariaSort('bw', 'gain') }, [sortHead('bw', 'gain', ['Best set ', h('b', { text: 'trend' })]), legend(bwKey)]),
      h('th', { cls: 'col-best' }, ['All-time ', h('b', { text: 'best' }), legend(['Any workout'])]),
      h('th', { cls: 'col-prs', 'aria-sort': ariaSort('bw', 'prs') }, [sortHead('bw', 'prs', ['PRs']), legend(['In this range'])]),
      h('th', { cls: 'col-last', 'aria-sort': ariaSort('bw', 'last') }, [sortHead('bw', 'last', ['Last ', h('b', { text: 'PR' })]), legend(['Any workout'])])
    ]))));
    var tbody = h('tbody');
    table.appendChild(tbody);
    els.view.appendChild(h('div', { cls: 'phone-key' }, legend(bwKey)));
    els.view.appendChild(h('div', { cls: 'scroll-x ladder-wrap' }, table));  // in the page first, so the open detail can measure its width
    var addRow = function (it, i) {
      var ex = it.ex, ch = it.change, open = state.exOpen && state.exBw && ex.id === state.exercise;
      var go = function () { if (open) { state.exOpen = false; render(); return; } state.exercise = ex.id; state.exBw = true; state.exOpen = true; render(); scrollToStrengthTop(); };
      var tr = h('tr', { 'data-hl': ex.name, cls: (i % 2 ? 'alt' : '') + (open ? ' sel' : ''), tabindex: '0', 'aria-expanded': String(open), 'aria-label': ex.name + ', best set ' + fBw(it.current, it.unit) });
      if (open) tr.id = 'ex-open';
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
      append(tr, [
        h('td', null, h('div', { cls: 'ex-cell' }, [h('span', { cls: 'chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' }), exIcon(ex, 30), h('div', null, [h('div', { cls: 'ex-name', text: ex.base }),
          h('div', { cls: 'ex-sub', text: (equipOf(ex, true) ? equipOf(ex, true) + ' · ' : '') + it.se.length + ' session' + (it.se.length === 1 ? '' : 's') }, h('span', { cls: 'ex-mus', text: ' · ' + ex.muscle }))])])),
        h('td', { cls: 'col-cur kv' }, [h('div', { cls: 'big', text: fBw(it.current, it.unit) }),
          h('div', { cls: 'delta ' + (ch > 0 ? 'up' : ch < 0 ? 'down' : ''), text: ch === null ? 'one session' : ch === 0 ? 'no change' : fBwChange(it) }),
          it.best ? h('div', { cls: 'delta pct-best' + (it.current >= it.best.value ? ' up' : ''), text: it.current >= it.best.value ? 'at best' : f0(it.current / it.best.value * 100) + '% of best' }) : null]),
        h('td', { cls: 'col-trend' }, bwTrend(it, r, tw, 46)),
        h('td', { cls: 'col-best kv' }, it.best ? [h('div', { cls: 'big', text: fBw(it.best.value, it.unit) }), h('div', { cls: 'ex-sub', text: fDate(it.best.d, it.best.d < M.today - 300) })] : null),
        h('td', { cls: 'col-prs kv' }, h('div', { cls: 'big' + (it.prs ? '' : ' zero'), text: f0(it.prs) })),
        h('td', { cls: 'col-last kv' }, h('div', { cls: 'when' + (it.lastPr ? '' : ' muted'), text: it.lastPr ? fDate(it.lastPr.d, it.lastPr.d < M.today - 300) : noPrText(it), title: it.lastPr ? null : noPrTip(it) }))
      ]);
      tbody.appendChild(tr);
      if (open) {
        var box = detailBox(null);
        tbody.appendChild(h('tr', { cls: 'ex-expand' }, h('td', { colspan: '6' }, box)));
        bwDetail(box, ex, r);
      }
    };
    if (groupsFor(rows)) groupSplit(rows).forEach(function (G) {
      var gh = groupHead('bw', G, '6', function (it) { return it.best && it.current >= it.best.value; });
      tbody.appendChild(gh.tr);
      if (!gh.closed) G.rows.forEach(addRow);
    });
    else rows.forEach(addRow);
  }
  // The detail for a bodyweight move or hold: best set per session over the range, and its PR history.
  function bwDetail(host, ex, r) {
    if (!ex || !ex.bw.length) return;
    var it = bwInRange(ex, r), unit = ex.bw[ex.bw.length - 1].unit, se = it ? it.se : [];
    var noun = unit === 's' ? 'Longest hold' : 'Best set';
    var head = h('div', { cls: 'kpis ex-kpis' }, [
      kpi(noun + ' (latest)', it ? fBw(it.current, unit) : '—', null, h('div', null, [it && it.change !== null ? h('div', { cls: 'delta ' + (it.change > 0 ? 'up' : it.change < 0 ? 'down' : ''), text: it.change === 0 ? 'no change' : fBwChange(it) + ' vs start of range' }) : h('div', { cls: 'delta', text: ' ' })])),
      kpi(noun + ' (all-time)', fBw(ex.bwBest.value, unit), null, h('div', { cls: 'delta', text: fDate(ex.bwBest.d, ex.bwBest.d < M.today - 300) })),
      kpi('Sessions in range', f0(se.length), null, h('div', { cls: 'delta', text: ex.bw.length + ' all-time' })),
      kpi('PRs in range', f0(it ? it.prs : 0), null, h('div', { cls: 'delta', text: ex.bw.filter(function (q) { return q.pr; }).length + ' all-time' }))
    ]);
    var left = h('div'), right = h('div');
    append(host, [h('div', { cls: 'ex-cell' }, [exIcon(ex, 40), h('div', null, [h('div', { cls: 'ex-name', style: 'font-size:16px', text: equipOf(ex, true) === ex.equip ? ex.name : ex.base }), h('div', { cls: 'ex-sub', text: ex.muscle + (ex.secondary && ex.secondary.length ? ' · also ' + ex.secondary.join(', ') : '') })])]), head, h('div', { cls: 'ex-detail-grid' }, [left, right])]);
    // a heading on each side, so the chart and "PR history" start on one line (layout fix, 18 Dec)
    left.appendChild(h('h3', { cls: 'csub', style: 'margin-top:0', text: unit === 's' ? 'Longest hold per session' : 'Most reps per session' }));
    append(left, legend([{ color: 'var(--context)', label: 'Session' }, { shape: 'diamond', color: 'var(--good)', label: 'PR' }, { shape: 'dash', color: 'var(--text-muted)', label: 'All-time best' }, wipKey(r), '· click a point for the workout'].filter(Boolean)));
    se = se.concat(wipSessions(ex.bw, r));  // the chart also shows the week in progress (I-34)
    if (!se.length) left.appendChild(h('p', { cls: 'note', text: 'No sessions of this exercise in the selected range.' }));
    else {
      var w = widthOf(left, 700), H = 200, pad = { l: 40, r: 44, t: 10, b: 20 };
      var x = lin(r.start, r.viewEnd, pad.l, w - pad.r), best = ex.bwBest.value;
      var ext = niceExtent(se.map(function (q) { return q.value; }).concat([best]));
      ext[0] = Math.max(0, ext[0]);
      var y = lin(ext[0], ext[1], H - pad.b, pad.t);
      var svg = svgBox(w, H, ex.name + ' best set per session');
      wipBand(svg, x, r, pad.t, H - pad.b);
      svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: y(best), y2: y(best), stroke: 'var(--text-muted)', 'stroke-dasharray': '4 3', opacity: 0.8 }));
      svg.appendChild(s('text', { x: w - pad.r + 4, y: y(best) - 3, text: 'Best', style: 'font-size:11px' }));
      svg.appendChild(s('text', { x: w - pad.r + 4, y: y(best) + 9, text: unit === 's' ? fHold(best) : f0(best), style: 'font-size:11px' }));
      niceTicks(ext[0], ext[1], 3).filter(function (v, i, a) { return v >= 0 && (a.length < 3 || y(v) >= pad.t + 12); }).forEach(function (v) {
        svg.appendChild(s('text', { x: pad.l - 6, y: y(v) + 3, 'text-anchor': 'end', text: unit === 's' ? fHold(v).replace(' min', '') : f0(v) }));
      });
      svg.appendChild(s('text', { x: 0, y: pad.t, text: unit === 's' ? 'TIME' : 'REPS' }));
      xAxis(svg, x, r.start, r.viewEnd, H - pad.b, w);
      if (se.length > 1) svg.appendChild(s('path', { d: pathOf(se.map(function (q) { return [x(q.d), y(q.value)]; })), fill: 'none', stroke: 'var(--good)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
      se.forEach(function (q) {
        svg.appendChild(q.pr ? prMark(r, q, x(q.d), y(q.value), 6, 2) : s('circle', { cx: x(q.d), cy: y(q.value), r: 4, fill: 'var(--context)' }));
      });
      se.forEach(function (q) {
        var hit = s('circle', { cls: 'hit', cx: x(q.d), cy: y(q.value), r: 10 });
        interact(hit, function () { return [fDateLong(q.d) + ' · ' + M.wById[q.wid].title, fBw(q.value, unit) + (q.pr ? ' · PR' : ''), q.nSets + ' working set' + (q.nSets === 1 ? '' : 's')].concat(isWip(r, q.d) ? [WIP_TIP] : []); }, function () { openDetail(q.wid); }, fDate(q.d) + ' ' + fBw(q.value, unit));
        svg.appendChild(hit);
      });
      left.appendChild(svg);
    }
    right.appendChild(h('h3', { cls: 'csub', style: 'margin-top:0', text: 'PR history (' + (unit === 's' ? 'longest hold' : 'most reps') + ')' }));
    var prsAll = ex.bw.filter(function (q) { return q.pr; }).slice().reverse();
    if (!prsAll.length) right.appendChild(h('p', { cls: 'note', text: 'No PRs yet. The first session is the baseline.' }));
    else right.appendChild(h('table', { cls: 'data roomy' }, [
      h('thead', null, h('tr', null, [h('th', { text: 'Date' }), h('th', { cls: 'n', text: unit === 's' ? 'Hold' : 'Reps' })])),
      h('tbody', null, prsAll.slice(0, 12).map(function (q) {
        var tr = h('tr', { cls: 'click', tabindex: '0', 'aria-label': 'PR ' + fBw(q.value, unit) + ', ' + fDate(q.d) + '. Opens the workout' }, [h('td', { text: fDate(q.d) }), h('td', { cls: 'n' }, [fBw(q.value, unit) + ' ', h('span', { cls: 'pr-tag', text: 'PR' })])]);
        tr.addEventListener('click', function () { openDetail(q.wid); });
        tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDetail(q.wid); } });
        return tr;
      }))
    ]));
    if (prsAll.length > 12) right.appendChild(h('p', { cls: 'note', text: '+ ' + (prsAll.length - 12) + ' earlier PRs' }));
  }
  // Each session's best set in the range, joined, with PRs as diamonds and the all-time best dashed.
  function bwTrend(it, r, w, hgt) {
    var svg = svgBox(w, hgt, it.ex.name + ' best set trend');
    var x = lin(r.start, r.end, 4, w - 4);
    var vals = it.se.map(function (q) { return q.value; }).concat(it.best ? [it.best.value] : []);
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi === lo) { lo = lo * 0.9; hi = hi * 1.1 || 1; }
    var y = lin(lo, hi, hgt - 5, 5);
    if (it.best) svg.appendChild(s('line', { x1: 4, x2: w - 4, y1: y(it.best.value), y2: y(it.best.value), stroke: 'var(--text-muted)', 'stroke-dasharray': '3 3' }));
    if (it.se.length > 1) svg.appendChild(s('path', { d: pathOf(it.se.map(function (q) { return [x(q.d), y(q.value)]; })), fill: 'none', stroke: 'var(--good)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    it.se.forEach(function (q) {
      svg.appendChild(q.pr ? s('path', { d: 'M' + x(q.d) + ' ' + (y(q.value) - 4.5) + 'l4.5 4.5l-4.5 4.5l-4.5-4.5z', fill: 'var(--good)' }) :
        s('circle', { cx: x(q.d), cy: y(q.value), r: 2.5, fill: 'var(--context)' }));
    });
    return svg;
  }

  // I-34: on a range that runs up to now, the charts reach on into the week in progress. I-41 (owner, 18 Dec):
  // one quiet mark everywhere, no "so far" text on the charts: a faint band behind the week (the same band on
  // the calendar column and the bar below it, so they read as one week), outlined bars and PRs, and a
  // "This week so far" key entry. The KPIs stay on the range.
  function isWip(r, d) { return r.live && d >= r.wipStart; }
  function wipWorkouts(r) { return r.live ? workoutsIn(r.wipStart, r.viewEnd) : []; }
  function wipSessions(list, r) { return r.live ? list.filter(function (q) { return q.d >= r.wipStart && fw(M.wById[q.wid]); }) : []; }
  function wipBand(svg, x, r, y0, y1) {
    if (!r.live) return;
    var a = x(r.wipStart - 0.5), b = x(r.viewEnd + 0.5);
    wipRect(svg, a, y0, b - a, y1 - y0);
  }
  function wipRect(svg, x0, y0, w, hh) { svg.appendChild(s('rect', { x: x0, y: y0, width: w, height: hh, rx: 3, fill: 'var(--context)', style: 'opacity:var(--wip-op, 0.24)' })); }  // brand.css: stronger in dark, where 0.24 vanished (critique, 20 Dec)
  // The main foci trained in the week in progress that the range has none of (owner, 19 Dec), with their count of
  // workouts this week, so a chart with no week axis can say they are waiting to be counted.
  function wipOnlyFoci(r) {
    if (!r.live) return [];
    var wip = wipWorkouts(r), ws = workoutsIn(r.start, r.end);
    return MAIN_FOCI.map(function (f) {
      var n = wip.filter(function (q) { return hasFocus(q, f); }).length;
      return n && !ws.some(function (q) { return hasFocus(q, f); }) ? { f: f, n: n } : null;
    }).filter(Boolean);
  }
  function wipFociText(list) {
    return list.map(function (x) { return x.f + ', ' + x.n + ' workout' + (x.n === 1 ? '' : 's'); }).join('; ');
  }
  // the note itself, or null: "This week so far: Legs, 1 workout. It joins the totals once the week ends."
  function wipNote(r) {
    var l = wipOnlyFoci(r);
    return l.length ? h('p', { cls: 'note' }, rich('**This week so far:** ' + wipFociText(l) + '. ' + (l.length === 1 ? 'It joins' : 'They join') + ' the totals once the week ends.')) : null;
  }
  // A heatmap's week-in-progress column also gets a small "Now" under it (owner, 19 Dec): the faint band is
  // mostly hidden behind the cells, and hard to see at all in dark mode. Under the grid, not over it, so it never
  // meets a month name. Kept inside the chart's right edge; it explains itself on hover.
  var WIP_LABEL_H = 14;
  function wipColLabel(svg, cx, y, W) {
    var t = s('text', { x: Math.min(cx, W - 12), y: y, 'text-anchor': 'middle', text: 'Now', style: 'font-size:11px;font-weight:700;fill:var(--text)' });
    svg.appendChild(t);
    interact(t, function () { return ['Now', 'The week in progress', WIP_TIP]; }, null, 'The last column is the week in progress');
  }
  function wipKey(r) { return r && r.live ? { shape: 'wip', label: 'This week so far', tip: 'wip' } : null; }
  var WIP_TIP = 'This week, so far: not in the range’s numbers yet';
  // set volume PR mark: a square (a diamond is an est. 1RM PR); hollow in the week in progress, like prMark
  function volMark(r, q, cx, cy, size, sw) {
    var a = size * 0.8;
    return isWip(r, q.d) ? s('rect', { x: cx - a + 1, y: cy - a + 1, width: 2 * a - 2, height: 2 * a - 2, fill: 'var(--bg)', stroke: 'var(--good)', 'stroke-width': 2 })
      : s('rect', { x: cx - a, y: cy - a, width: 2 * a, height: 2 * a, fill: 'var(--good)', stroke: 'var(--bg)', 'stroke-width': sw });
  }
  function prMark(r, q, cx, cy, size, sw) {
    return isWip(r, q.d) ? s('path', { d: diamond(cx, cy, size - 1), fill: 'var(--bg)', stroke: 'var(--good)', 'stroke-width': 2 })
      : s('path', { d: diamond(cx, cy, size), fill: 'var(--good)', stroke: 'var(--bg)', 'stroke-width': sw });
  }

  function sessionTip(ex, se) {
    return [fDateLong(se.d), fKg(se.e1rm) + ' ' + uOf(ex) + ' est. 1RM' + (se.prE ? ' · PR' : ''),
      'Best set volume ' + fKg(se.vol) + ' ' + uOf(ex) + ' (' + fKg(se.volSet.kg) + ' × ' + se.volSet.reps + ')' + (se.prV ? ' · PR' : ''),
      // a heaviest-weight PR counts too (I-61), so the tooltip names it (code review, 21 Dec)
      se.prW ? 'Heaviest weight ' + fKg(se.top) + ' ' + uOf(ex) + ' (' + fKg(se.topSet.kg) + ' × ' + se.topSet.reps + ') · PR' : null,
      fKg(se.best.kg) + ' ' + uOf(ex) + ' × ' + se.best.reps + ' · best of ' + se.nSets + ' working set' + (se.nSets === 1 ? '' : 's') + (se.reliable ? ' · ' + ROLL + '-session avg ' + fKg(se.roll) + ' ' + uOf(ex) : '')].concat(se.reliable ? (se.hiBest && se.hiE1rm > se.e1rm ? ['A ' + se.hiBest.reps + '-rep set estimated ' + fKg(se.hiE1rm) + ' ' + uOf(ex) + '; sets over ' + MAX_RELIABLE_REPS + ' reps are left out'] : []) : ['Only sets over ' + MAX_RELIABLE_REPS + ' reps: less reliable, left out of the average']);
  }

  function miniTrend(ex, r, w, hgt, best, met) {
    met = met || METRICS.e1rm;
    var v = met.v, roll = met.roll;
    var se = ex.sessions.filter(function (x) { return inR(x.d, r.start, r.end) && fw(M.wById[x.wid]); });
    var svg = svgBox(w, hgt, ex.name + ' ' + met.long + ' trend');
    if (!se.length) return svg;
    var x = lin(r.start, r.end, 4, w - 4);
    var ext = niceExtent(se.map(v).concat(se.map(roll)).concat(best ? [v(best)] : []));
    var y = lin(ext[0], ext[1], hgt - 4, 4);
    if (best) svg.appendChild(s('line', { x1: 4, x2: w - 4, y1: y(v(best)), y2: y(v(best)), stroke: 'var(--text-muted)', 'stroke-dasharray': '3 3', opacity: 0.8 }));
    se.forEach(function (q) { svg.appendChild(s('circle', met.rel(q) ? { cx: x(q.d), cy: y(v(q)), r: 2.2, fill: 'var(--context)' } : { cx: x(q.d), cy: y(v(q)), r: 2, fill: 'var(--bg)', stroke: 'var(--context)', 'stroke-width': 1.2 })); });
    var relSe = se.filter(met.rel);
    // The rolling average reaches back before the range, so with only a few sessions in range it can fall while the
    // sessions rise (Leg Press, Dec 2026). Under ROLL sessions the line joins the sessions themselves instead.
    var few = relSe.length < ROLL;
    if (relSe.length > 1) svg.appendChild(s('path', { d: pathOf(relSe.map(function (q) { return [x(q.d), y(few ? v(q) : roll(q))]; })), fill: 'none', stroke: 'var(--good)', 'stroke-width': few ? 1.5 : 2, 'stroke-linejoin': 'round' }));
    se.filter(met.pr).forEach(function (q) { svg.appendChild(met.mark === 'sq' ? s('rect', { x: x(q.d) - 3, y: y(v(q)) - 3, width: 6, height: 6, fill: 'var(--good)', stroke: 'var(--bg)', 'stroke-width': 1 })
      : s('path', { d: diamond(x(q.d), y(v(q)), 4), fill: 'var(--good)', stroke: 'var(--bg)', 'stroke-width': 1 })); });
    return svg;
  }
  function miniStep(ex, r, w, hgt) {
    var se = ex.sessions.filter(function (x) { return inR(x.d, r.start, r.end) && fw(M.wById[x.wid]); });
    var svg = svgBox(w, hgt, ex.name + ' top set weight');
    if (!se.length) return svg;
    var lw = 60, x = lin(r.start, r.end, 4, w - lw);  // right margin holds the "170 kg" label or the boxed "PR 162.5"
    // heaviest top set up to the range end, the same cut-off as All-time best and Last PR (I-54)
    var maxTop = ex.sessions.reduce(function (m, q) { return q.d <= r.end ? Math.max(m, q.top) : m; }, 0);
    var vals = se.map(function (q) { return q.top; }).concat([maxTop]);
    var ext = topExtent(vals), y = lin(ext[0], ext[1], hgt - 4, 6);
    var pts = se.map(function (q) { return [x(q.d), y(q.top)]; });
    pts.push([x(Math.min(r.end, M.today)), y(se[se.length - 1].top)]);
    // Reference: dashed at the all-time heaviest top set, labelled with its weight. When a weight PR was set in
    // this range the label is boxed and reads "PR 170" (as on the detail chart), so the weight still shows (I-57).
    var py = y(maxTop), prIn = se.filter(function (q) { return q.prW; });
    svg.appendChild(s('line', { x1: 4, x2: w - lw, y1: py, y2: py, stroke: 'var(--rule)', 'stroke-dasharray': '3 3' }));
    svg.appendChild(s('path', { d: pathOf(pts, true), fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.6 }));
    var bx = w - lw + 4;
    var lbl = fKg(maxTop) + ' ' + WU;
    if (prIn.length) {
      var lt = 'PR ' + fKg(maxTop), bw = Math.ceil(textW(lt, 11, 700)) + 8;
      svg.appendChild(s('rect', { x: bx, y: py - 8, width: bw, height: 16, rx: 2, fill: 'var(--bg)', stroke: 'var(--good-text)' }));
      svg.appendChild(s('text', { x: bx + bw / 2, y: py + 4, 'text-anchor': 'middle', text: lt, style: 'fill:var(--good-text);font-weight:700;font-size:11px' }));
    } else {
      svg.appendChild(s('text', { x: bx, y: py + 3.5, text: lbl, style: 'font-size:11px' }));
    }
    var hit = s('rect', { cls: 'hit', x: 0, y: 0, width: w, height: hgt });
    interact(hit, function () { var l = se[se.length - 1]; return ['Top set weight · latest ' + fDate(l.d), fKg(l.top) + ' ' + uOf(ex), 'All-time heaviest: ' + fKg(maxTop) + ' ' + uOf(ex), prIn.length ? prIn.length + ' weight PR' + (prIn.length === 1 ? '' : 's') + ' in this range' : 'No weight PR in this range']; });
    svg.appendChild(hit);
    return svg;
  }
  // Reps of each session's top set, under the top weight chart (I-67): did the reps hold as the weight went up?
  function repsStrip(left, ex, se, r, x, w, pad, H2) {
    left.appendChild(h('h3', { cls: 'csub', text: 'Reps of the top set' }));
    left.appendChild(legend([{ color: 'var(--text-muted)', label: 'Reps at the session’s top weight' }]));
    var reps = function (q) { return q.topSet ? q.topSet.reps : 0; };
    var hi = Math.max.apply(null, se.map(reps).concat([1]));
    var top = niceTicks(0, hi, 2), ymax = Math.max(hi, top[top.length - 1]);
    var y2 = lin(0, ymax, H2 - pad.b, pad.t);
    var svg2 = svgBox(w, H2, ex.name + ' reps of the top set per session');
    wipBand(svg2, x, r, pad.t, H2 - pad.b);
    xAxis(svg2, x, r.start, r.viewEnd, H2 - pad.b, w);
    top.forEach(function (v) { svg2.appendChild(s('text', { x: pad.l - 6, y: y2(v) + 3, 'text-anchor': 'end', text: f0(v) })); });
    svg2.appendChild(s('path', { d: pathOf(se.map(function (q) { return [x(q.d), y2(reps(q))]; })), fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
    se.forEach(function (q) {
      svg2.appendChild(s('circle', { cx: x(q.d), cy: y2(reps(q)), r: 3, fill: 'var(--text-muted)' }));
      var hit = s('circle', { cls: 'hit', cx: x(q.d), cy: y2(reps(q)), r: 8 });
      interact(hit, function () { return [fDateLong(q.d), fKg(q.top) + ' ' + uOf(ex) + ' × ' + reps(q) + ' top set'].concat(isWip(r, q.d) ? [WIP_TIP] : []); }, function () { openDetail(q.wid); });
      svg2.appendChild(hit);
    });
    left.appendChild(svg2);
  }
  function exerciseDetail(host, ex, r) {
    if (!ex) return;
    var se = ex.sessions.filter(function (x) { return inR(x.d, r.start, r.end) && fw(M.wById[x.wid]); });
    var met = SM(), v = met.v, roll = met.roll;
    var it = exInRange(ex, r, met);
    var head = h('div', { cls: 'kpis ex-kpis' }, [
      kpi(met.label + ' (latest)', it ? fKg(it.current) : '—', uOf(ex), h('div', null, [it && it.change !== null ? h('div', { cls: 'delta ' + (it.change > 0 ? 'up' : it.change < 0 ? 'down' : '') , text: it.change === 0 ? 'no change' : (it.change > 0 ? '+' : '−') + fKg(Math.abs(it.change)) + ' ' + WU + ' vs start of range' }) : h('div', { cls: 'delta', text: ' ' }),
        it && it.best ? h('div', { cls: 'delta' + (it.pctBest >= 99.95 ? ' up' : ''), text: fPctBest(it.pctBest) + ' (' + fKg(v(it.best)) + ' ' + uOf(ex) + ')', title: 'All-time best set on ' + fDateLong(it.best.d) }) : null])),
      // with top weight as the measure, the first tile already says it: show the reps it was lifted for instead
      met.id === 'top' && se.length ? kpi('Reps at top weight', f0(se[se.length - 1].topSet.reps), null, h('div', { cls: 'delta', text: 'latest session · ' + fKg(se[se.length - 1].top) + ' ' + uOf(ex) }))
        : kpi('Heaviest weight (all-time)', fKg(ex.maxTop), uOf(ex), (function () { var hw = ex.sessions.filter(function (q) { return q.top === ex.maxTop; })[0];  // first to reach it (I-73)
          return h('div', { cls: 'delta', text: hw ? fKg(hw.topSet.kg) + ' × ' + hw.topSet.reps + ' · ' + fDate(hw.d, hw.d < M.today - 300) : (ex.equip || ' ') }); })()),
      kpi('Sessions in range', f0(se.length), null, h('div', { cls: 'delta', text: ex.sessions.length + ' all-time' })),
      kpi('PRs in range', f0(it ? it.prs : 0), null, h('div', { cls: 'delta', text: ex.sessions.filter(isPr).length + ' all-time' }))
    ]);
    var left = h('div'), right = h('div');
    append(host, [h('div', { cls: 'ex-cell' }, [exIcon(ex, 40), h('div', null, [h('div', { cls: 'ex-name', style: 'font-size:16px', text: ex.name }), h('div', { cls: 'ex-sub', text: ex.muscle + (ex.secondary && ex.secondary.length ? ' · also ' + ex.secondary.join(', ') : '') })])]), head, h('div', { cls: 'ex-detail-grid' }, [left, right])]);
    left.appendChild(h('h3', { cls: 'csub', style: 'margin-top:0', text: met.label + ' per session' }));
    append(left, legend([{ color: 'var(--context)', label: 'Session ' + met.lower }, { shape: 'line', color: 'var(--good)', label: ROLL + '-session avg' }, met.id === 'e1rm' ? { shape: 'ring', color: 'var(--context)', label: 'Only sets over ' + MAX_RELIABLE_REPS + ' reps (not in avg)' } : null, { shape: met.mark, color: 'var(--good)', label: met.prLabel }, { shape: 'dash', color: 'var(--text-muted)', label: 'All-time best' }, wipKey(r), '· click a point for the workout'].filter(Boolean)));
    var w = widthOf(left, 700);
    se = se.concat(wipSessions(ex.sessions, r));  // the charts also show the week in progress (I-34)
    if (!se.length) { left.appendChild(h('p', { cls: 'note', text: 'No sessions of this exercise in the selected range.' })); }
    else {
      var pad = { l: 34, r: 52, t: 10, b: 20 };  // 52: room for the boxed "PR 100" in the margin
      var H1 = 200, H2 = 90;
      var x = lin(r.start, r.viewEnd, pad.l, w - pad.r);
      // main panel: the Strength measure (I-67)
      var bestE = it && it.best ? v(it.best) : null;
      var ext = niceExtent(se.map(v).concat(se.map(roll)).concat(bestE ? [bestE] : []));
      var y = lin(ext[0], ext[1], H1 - pad.b, pad.t);
      var svg = svgBox(w, H1, ex.name + ' ' + met.long + ' per session with rolling average and PRs');
      wipBand(svg, x, r, pad.t, H1 - pad.b);
      if (bestE) {
        svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: y(bestE), y2: y(bestE), stroke: 'var(--text-muted)', 'stroke-dasharray': '4 3', opacity: 0.8 }));
        // the latest PR's "PR 148.3" label says the same as "Best 148.3" when that PR is the best, and near the
        // right edge the two collide (I-71): then only the PR label shows
        var lastPrQ = se.filter(met.pr).pop();
        var prIsBest = lastPrQ && Math.abs(v(lastPrQ) - bestE) < 0.05 && x(lastPrQ.d) + 40 > w - pad.r - 30;
        if (!prIsBest) {
          svg.appendChild(s('text', { x: w - pad.r + 4, y: y(bestE) - 3, text: 'Best', style: 'font-size:11px' }));
          svg.appendChild(s('text', { x: w - pad.r + 4, y: y(bestE) + 9, text: fKg(bestE), style: 'font-size:11px' }));
        }
      }
      niceTicks(ext[0], ext[1], 3).filter(function (v, i, a) { return a.length < 3 || y(v) >= pad.t + 12; }).forEach(function (v) {  // keep clear of the KG unit
        svg.appendChild(s('text', { x: pad.l - 6, y: y(v) + 3, 'text-anchor': 'end', text: fKg(v) }));
      });
      svg.appendChild(s('text', { x: 0, y: pad.t, text: WU.toUpperCase() }));
      xAxis(svg, x, r.start, r.viewEnd, H1 - pad.b, w);
      se.forEach(function (q) {
        var c = s('circle', met.rel(q) ? { cx: x(q.d), cy: y(v(q)), r: 4, fill: 'var(--context)' } : { cx: x(q.d), cy: y(v(q)), r: 3.5, fill: 'var(--bg)', stroke: 'var(--context)', 'stroke-width': 2 });
        svg.appendChild(c);
      });
      var relSe = se.filter(met.rel);
      // The rolling average reaches back before the range, so with only a few sessions in range it can fall while the
    // sessions rise (Leg Press, Dec 2026). Under ROLL sessions the line joins the sessions themselves instead.
    var few = relSe.length < ROLL;
    if (relSe.length > 1) svg.appendChild(s('path', { d: pathOf(relSe.map(function (q) { return [x(q.d), y(few ? v(q) : roll(q))]; })), fill: 'none', stroke: 'var(--good)', 'stroke-width': few ? 1.5 : 2, 'stroke-linejoin': 'round' }));
      var last = se[se.length - 1], lastRel = relSe.length ? relSe[relSe.length - 1] : last;
      // I-06: the average's end label sits right of its last point. When that runs into the "Best" label in the
      // right margin (the latest sessions near the end, the average near the best), it drops below the Best pair.
      var ax = x(lastRel.d) + 8, ay = y(roll(lastRel)) + 4;
      if (bestE && ax + 36 > w - pad.r && ay > y(bestE) - 16 && ay < y(bestE) + 24) ay = y(bestE) + 24;
      // an average within 2% of the best would only repeat the Best label beside it
      if (!(bestE && ax + 36 > w - pad.r && Math.abs(roll(lastRel) - bestE) <= bestE * 0.02)) svg.appendChild(s('text', { x: ax, y: ay, text: fKg(Math.round(roll(lastRel) * 10) / 10), style: 'fill:var(--good-text);font-size:11px;font-weight:700' }));
      // only the measure's own record is marked (critique, 19 Dec: an est. 1RM diamond on the top weight chart sat
      // off the line); the "PR 100" label is the latest of them
      var prs = se.filter(met.pr);
      prs.forEach(function (q) { svg.appendChild((met.mark === 'sq' ? volMark : prMark)(r, q, x(q.d), y(v(q)), 6, 2)); });
      if (prs.length) { var lp = prs[prs.length - 1]; svg.appendChild(s('text', { x: x(lp.d), y: y(v(lp)) - 10, 'text-anchor': 'middle', text: 'PR ' + fKg(v(lp)), style: 'fill:var(--good-text);font-weight:700' })); }
      se.forEach(function (q) {
        var hit = s('circle', { cls: 'hit', cx: x(q.d), cy: y(v(q)), r: 10 });
        interact(hit, function () { return sessionTip(ex, q).concat(isWip(r, q.d) ? [WIP_TIP] : []); }, function () { openDetail(q.wid); }, fDate(q.d) + ' ' + fKg(v(q)) + ' ' + uOf(ex));
        svg.appendChild(hit);
      });
      left.appendChild(svg);
      // The strip under it, shared x (I-67): top weight, so a gain from more reps at a lighter weight shows; when
      // the main chart is top weight, the reps of each top set instead.
      if (met.id === 'top') repsStrip(left, ex, se, r, x, w, pad, H2);
      else {
      left.appendChild(h('h3', { cls: 'csub', text: 'Top set weight (' + uOf(ex) + ')' }));
      left.appendChild(legend([{ shape: 'line', color: 'var(--text-muted)', label: 'Heaviest weight to date' }]));
      var ext2 = topExtent(se.map(function (q) { return q.top; }).concat([ex.maxTop]));
      var y2 = lin(ext2[0], ext2[1], H2 - pad.b, pad.t);
      var svg2 = svgBox(w, H2, ex.name + ' top set weight per session');
      wipBand(svg2, x, r, pad.t, H2 - pad.b);
      xAxis(svg2, x, r.start, r.viewEnd, H2 - pad.b, w);
      var py = y2(ex.maxTop);
      svg2.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: py, y2: py, stroke: 'var(--rule)', 'stroke-dasharray': '3 3' }));
      var pts = se.map(function (q) { return [x(q.d), y2(q.top)]; });
      pts.push([x(Math.min(r.viewEnd, M.today)), y2(last.top)]);
      svg2.appendChild(s('path', { d: pathOf(pts, true), fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 2 }));
      // Boxed "PR 30" only when a weight PR is on the chart, as on the ladder (I-57); otherwise a plain "30 kg"
      if (se.some(function (q) { return q.prW; })) {
        svg2.appendChild(s('rect', { x: w - pad.r + 4, y: py - 9, width: 42, height: 18, rx: 2, fill: 'var(--bg)', stroke: 'var(--good-text)' }));
        svg2.appendChild(s('text', { x: w - pad.r + 25, y: py + 4, 'text-anchor': 'middle', text: 'PR ' + fKg(ex.maxTop), style: 'fill:var(--good-text);font-weight:700;font-size:11px' }));
      } else {
        svg2.appendChild(s('text', { x: w - pad.r + 6, y: py + 4, text: fKg(ex.maxTop) + ' ' + uOf(ex), style: 'font-size:11px' }));
      }
      niceTicks(ext2[0], ext2[1], 2).forEach(function (v) {
        svg2.appendChild(s('text', { x: pad.l - 6, y: y2(v) + 3, 'text-anchor': 'end', text: fKg(v) }));
      });
      se.forEach(function (q) {
        var hit = s('circle', { cls: 'hit', cx: x(q.d), cy: y2(q.top), r: 8 });
        interact(hit, function () { return [fDateLong(q.d), fKg(q.top) + ' ' + uOf(ex) + ' top set' + (q.prW ? ' · weight PR' : ''), 'All-time heaviest ' + fKg(ex.maxTop) + ' ' + uOf(ex)].concat(isWip(r, q.d) ? [WIP_TIP] : []); }, function () { openDetail(q.wid); });
        svg2.appendChild(hit);
      });
      left.appendChild(svg2);
      }
    }
    // PR history (right), collapsed (owner, 19 Dec): one row per record type with its latest PR, and a button
    // that opens that type's earlier PRs underneath. Types follow Hevy's: est. 1RM, heaviest weight, set volume.
    right.appendChild(h('h3', { cls: 'csub', style: 'margin-top:0', text: 'PR history' }));
    var kinds = [
      { label: 'Est. 1RM', pr: function (q) { return q.prE; }, val: function (q) { return q.e1rm; }, set: function (q) { return q.best; } },
      { label: 'Heaviest weight', pr: function (q) { return q.prW; }, val: function (q) { return q.top; }, set: function (q) { return q.topSet; } },
      { label: 'Set volume', pr: function (q) { return q.prV; }, val: function (q) { return q.vol; }, set: function (q) { return q.volSet; } }
    ];
    var open = function (q) { return function () { openDetail(q.wid); }; };
    var rowFor = function (q, k, cls, kids) {
      var tr = h('tr', { cls: 'click ' + cls, tabindex: '0', 'aria-label': k.label + ' ' + fKg(k.val(q)) + ' ' + uOf(ex) + ', ' + fDate(q.d) + '. Opens the workout' }, kids);
      tr.addEventListener('click', open(q));
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(q)(); } });
      return tr;
    };
    var setTxt = function (st) { return st ? fKg(st.kg) + ' × ' + st.reps : ''; };
    // The detail's right column is narrow, so each type gets a heading line (name, and the button) over three
    // columns: best, set, date.
    var ptab = h('table', { cls: 'data roomy pr-hist' }, h('thead', null, h('tr', null, [h('th', { cls: 'n', text: 'Best' }), h('th', { text: 'Set' }), h('th', { text: 'Date' })])));
    kinds.forEach(function (k) {
      var prs = ex.sessions.filter(k.pr).slice().reverse();  // newest first
      var q = prs.length ? prs[0] : ex.sessions[0];          // no PR yet: the first session is the baseline
      if (!q) return;
      var body = h('tbody');
      var more = prs.length - 1, hist = [];
      var btn = more > 0 ? h('button', { type: 'button', cls: 'linkish pr-more', 'aria-expanded': 'false', text: '+' + more + ' earlier',
        onclick: function (ev) {
          ev.stopPropagation();
          var on = btn.getAttribute('aria-expanded') !== 'true';
          btn.setAttribute('aria-expanded', String(on));
          hist.forEach(function (r) { r.hidden = !on; });
        } }) : null;
      body.appendChild(h('tr', { cls: 'pr-head' }, h('td', { colspan: '3' }, h('div', { cls: 'pr-head-in' }, [h('span', { cls: 'pr-kind', text: k.label }),
        btn || h('span', { cls: 'muted', text: prs.length ? 'first PR' : 'no PR yet' })]))));
      body.appendChild(rowFor(q, k, 'pr-cat', [
        h('td', { cls: 'n' }, [h('b', { text: fKg(k.val(q)) }), ' ' + uOf(ex) + ' ', prs.length ? h('span', { cls: 'pr-tag', text: 'PR' }) : null]),
        h('td', { text: setTxt(k.set(q)) }), h('td', { cls: 'muted', text: prs.length ? fDate(q.d, q.d < M.today - 300) : 'baseline' })]));
      prs.slice(1).forEach(function (p) {
        var r = rowFor(p, k, 'pr-old', [h('td', { cls: 'n', text: fKg(k.val(p)) + ' ' + uOf(ex) }), h('td', { text: setTxt(k.set(p)) }), h('td', { cls: 'muted', text: fDate(p.d, p.d < M.today - 300) })]);
        r.hidden = true; hist.push(r); body.appendChild(r);
      });
      ptab.appendChild(body);
    });
    right.appendChild(ptab);
    right.appendChild(h('p', { cls: 'note', text: 'Each record’s latest PR, since ' + fMonthYear(M.dataStart) + '. Select a row for that workout. The first session is the baseline.' }));
  }

  // ======================================================================== CONSISTENCY (Q2)
  // Short labels so the key fits one line on a phone (owner, 18 Dec): the Target and Stretch lines carry their
  // numbers, and each label's explanation gives the rule.
  function weekLegend(r) {
    // I-102: the same key as tgtLegend (Effort), on target first, with its count
    var items = TGT ? [{ color: 'var(--good)', label: 'On target (' + TARGET + '+ workouts)', tip: 'target' }, { color: 'var(--bad)', label: 'Missed (under ' + TARGET + ')', tip: 'missed' }] : [{ color: 'var(--good)', label: 'Workouts' }];
    if (STRETCH !== null) items.push({ shape: 'star', color: 'var(--good-text)', label: 'Stretch', tip: 'stretch' });
    if (!CFG.cardioCounts) items.push({ color: 'var(--context)', label: 'Cardio, not counted' });
    if (wipKey(r)) items.push(wipKey(r));
    return legend(items);
  }
  // One week grid shared by the training-days calendar and the workouts-per-week bars, so each week reads
  // straight down from its seven days to its bar. Columns are capped in width (52px) so short ranges stay readable;
  // long ranges get a minimum width and the two charts scroll sideways together.
  function weekGrid(r, w) {
    var w0 = weekStart(r.start), nW = Math.floor((weekStart(r.viewEnd) - w0) / 7) + 1, labelW = 34, padR = 80;  // room for "Stretch 4" at 12px
    // Columns up to 80px so a short range fills the full-width section; cells widen (to 46px) but stay 24px tall
    // (I-106: was 34; the 7 day rows then took ~270px on a 12-week range)
    var slot = Math.max(14, Math.min(80, Math.floor((w - labelW - padR) / nW)));
    var cell = Math.min(46, slot - 3);
    return { w0: w0, nW: nW, labelW: labelW, padR: padR, slot: slot, cell: cell, cellH: Math.min(24, cell), W: labelW + nW * slot + padR };
  }
  function weeklyBars(r, w, hgt, grid) {
    var weeks = weeksIn(r.start, r.viewEnd, true);  // the weekly target is about all training, so ignore the focus filter
    var pad = grid ? { l: grid.labelW, r: grid.padR, t: 16, b: 20 } : { l: 36, r: 80, t: 16, b: 20 };  // 80: room for "STRETCH 4"; 36: the "Week" axis title
    // I-105: the chart says what the takeaway says about it, over the weeks it means: misses bunched in the later
    // half of the range ("3 misses in the last 6 weeks"), or else the current streak, bracketed above the bars
    var ann = TGT ? weekNote(r, weeks) : null;
    if (ann) pad.t += 16;
    if (grid) w = grid.W;
    // on its own (the Overview card): at most VISIBLE_WEEKS fit the width; longer ranges keep that bar width and
    // scroll sideways, opening on the latest week (I-43)
    // (plus the week in progress, so a 26-week range fits whole)
    else if (weeks.length > VISIBLE_WEEKS + 1) w = pad.l + pad.r + weeks.length * (w - pad.l - pad.r) / (VISIBLE_WEEKS + 1);
    var maxN = Math.max(TGT ? (STRETCH || TARGET) + 1 : 3, Math.max.apply(null, weeks.map(function (k) { return k.list.length; })));
    var y = lin(0, maxN, hgt - pad.b, pad.t);
    var slot = grid ? grid.slot : (w - pad.l - pad.r) / weeks.length, bw = grid ? grid.cell : Math.max(2, Math.min(22, slot - 2));
    var svg = svgBox(w, hgt, 'Workouts per week. ' + weeks.filter(function (k) { return !k.partial && k.n >= THRESH; }).length + ' of ' + weeks.filter(function (k) { return !k.partial; }).length + (TGT ? ' complete weeks on target.' : ' complete weeks with a workout.'));
    var xr = function (i) { return pad.l + slot * i + (slot - bw) / 2; };
    weeks.forEach(function (k, i) { if (k.partial) wipRect(svg, pad.l + slot * i + 1, pad.t - 10, slot - 2, y(0) - pad.t + 10); });  // I-41
    // reference lines
    [TGT ? [TARGET, 'Target ' + TARGET, 'var(--text-muted)', 1] : null, STRETCH !== null ? [STRETCH, 'Stretch ' + STRETCH, 'var(--context)', 1] : null].filter(Boolean).forEach(function (ref) {
      var yy = y(ref[0]);
      svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r + 4, y1: yy, y2: yy, stroke: ref[2], 'stroke-dasharray': '4 3', 'stroke-width': ref[3] }));
      svg.appendChild(s('text', { x: w - pad.r + 8, y: yy + 4, text: ref[1], style: 'font-size:12px' }));
    });
    svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r + 4, y1: y(0), y2: y(0), stroke: 'var(--rule)' }));
    weeks.forEach(function (k, i) {
      var st = weekStatus(k.n), x0 = xr(i), tot = k.list.length;
      var color = st === 'missed' ? 'var(--bad)' : 'var(--good)';
      var extra = tot - k.n;  // cardio-only workouts that don't count (Settings): grey blocks on top
      // One block per workout, stacked oldest at the bottom with a thin gap, so each block can open its own
      // workout. The whole bar still reads as the week's count; only the top block has rounded corners.
      var weekLine = function () { var wd = statusWord(st, k.partial, k.n); return (wd ? wd + ' · ' : '') + k.n + ' workout' + (k.n === 1 ? '' : 's') + (extra ? ' + ' + extra + ' cardio only, not counted' : ''); };
      k.list.forEach(function (q, j) {
        var top = y(j + 1) + (j < tot - 1 ? 1.5 : 0), bot = y(j), fill = j < k.n ? color : 'var(--context)';
        if (k.partial) svg.appendChild(s('path', { d: j === tot - 1 ? barPath(x0 + 0.75, bw - 1.5, bot - 0.75, top + 0.75) : 'M' + (x0 + 0.75) + ',' + (bot - 0.75) + 'V' + (top + 0.75) + 'H' + (x0 + bw - 0.75) + 'V' + (bot - 0.75) + 'Z', fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.5 }));
        else svg.appendChild(j === tot - 1 ? s('path', { d: barPath(x0, bw, bot, top), fill: fill }) : s('rect', { x: x0, y: top, width: bw, height: bot - top, fill: fill }));
      });
      if (!k.n && !k.partial && TGT) svg.appendChild(s('rect', { x: x0, y: y(0) - 2, width: bw, height: 2, fill: 'var(--bad)' }));
      if (st === 'stretch' && !k.partial) svg.appendChild(s('text', { x: x0 + bw / 2, y: y(k.n) - 3, 'text-anchor': 'middle', text: '★', style: 'fill:var(--good-text);font-size:10px' }));
      // the week in progress: outlined on its band, never coral or ★ (I-41)
      // empty space above the bar: the week summary, no click
      var hit = s('rect', { cls: 'hit', x: pad.l + slot * i, y: pad.t - 10, width: slot, height: Math.max(0, y(tot) - pad.t + 10) });
      interact(hit, function () {
        var wd = statusWord(st, k.partial, k.n);
        return ['Week of ' + fDate(k.start) + (k.partial ? ' (in progress)' : ''), k.n + ' workout' + (k.n === 1 ? '' : 's') + (extra ? ' + ' + extra + ' cardio only, not counted' : ''),
          (wd ? wd + ' · ' : '') + k.list.slice().sort(function (a, b) { return a.d - b.d; }).map(function (w2) { return DOW[dow(w2.d)]; }).join(', ')];
      }, null, 'Week of ' + fDate(k.start) + ', ' + k.n + ' workouts');
      hit.style.cursor = 'default';
      svg.appendChild(hit);
      k.list.forEach(function (q, j) {
        var bh = s('rect', { cls: 'hit', x: pad.l + slot * i, y: y(j + 1), width: slot, height: y(j) - y(j + 1) });
        interact(bh, function () {
          return ['Week of ' + fDate(k.start) + ' · workout ' + (j + 1) + ' of ' + tot + (j < k.n ? '' : ' (cardio only, not counted)'), fDateLong(q.d), q.label + ' · ' + fTime(q.start) + ' · ' + f0(q.dur) + ' min · ' + q.workingSets + ' working sets', weekLine()];
        }, function () { openDetail(q.id); }, fDate(q.d) + ', ' + q.label + ', workout ' + (j + 1) + ' of ' + tot + ' in the week');
        svg.appendChild(bh);
      });
    });
    if (ann) {
      var ax0 = xr(ann.i0), ax1 = xr(ann.i1) + bw, ay = pad.t - 14, col = ann.bad ? 'var(--bad-text)' : 'var(--good-text)';
      svg.appendChild(s('path', { d: (ann.open ? 'M' + ax0 + ',' + ay : 'M' + ax0 + ',' + (ay + 4) + 'V' + ay) + 'H' + ax1 + 'V' + (ay + 4), fill: 'none', stroke: col, 'stroke-width': 1.25 }));
      var tw = textW(ann.text.join(''), 12), tx = Math.max(tw, ax1);
      var at = s('text', { x: tx, y: ay - 4, 'text-anchor': 'end', style: 'font-size:12px;fill:' + col });
      ann.text.forEach(function (part, j) { at.appendChild(s('tspan', { text: part, style: j === 1 ? 'font-weight:700' : null })); });
      svg.appendChild(at);
    }
    // month labels
    var lastM = -1;
    weeks.forEach(function (k, i) {
      var m = new Date((k.start + 3) * 864e5).getUTCMonth();
      if (m !== lastM && (i > 0 || weeks.length < 6)) {
        // every month when there's room (bars keep their width now and scroll, I-43); every other one only when cramped
        if (weeks.length <= 10 || i === 0 || m % (slot * 4.35 < 30 ? 2 : 1) === 0) svg.appendChild(s('text', { x: xr(i), y: hgt - 6, text: MON[m] }));
      }
      lastM = m;
    });
    if (pad.l) svg.appendChild(axisTitle(0, hgt - 6, 'Week'));  // one bar per week; the month labels place them (pinned outside when the chart scrolls)
    return svg;
  }

  // The weekly bars' note (I-105): { i0, i1 (bar indexes), text: [before, bold, after], bad, open (runs on
  // past the left edge) } or null. Misses bunched late come first, as in the Overview takeaway; else a current
  // streak of 3+ weeks, when the range runs up to the latest complete week.
  function weekNote(r, weeks) {
    var comp = weeks.filter(function (k) { return !k.partial; }), n = comp.length;
    if (n < 4) return null;
    var ts = targetStats(r);
    if (ts.lateHalf) {
      var first = n; comp.forEach(function (k, i) { if (k.n < THRESH && i < first) first = i; });
      return { i0: first, i1: n - 1, text: ['', ts.misses + ' misses', ' in the last ' + ts.lateHalf + ' weeks'], bad: true };
    }
    if (r.end < lastFullWeekEnd()) return null;
    // the week in progress joins the bracket once it is on target, as it joins the streak
    var st = streaks(), lw = weeks[weeks.length - 1], live = lw.partial && lw.n >= THRESH ? 1 : 0, inRange = st.current - live;
    if (inRange < 3) return null;
    var span = Math.min(inRange, n);
    return { i0: n - span, i1: n - 1 + live, text: ['Current streak ', st.current + ' weeks', ''], open: inRange > n };
  }

  function viewConsistency(r) {
    var weeks = weeksIn(r.start, r.end, true), complete = weeks.filter(function (k) { return !k.partial; });
    var on = complete.filter(function (k) { return k.n >= THRESH; }).length, stretch = STRETCH === null ? 0 : complete.filter(function (k) { return k.n >= STRETCH; }).length;
    var st = streaks();
    // Weeks on target and streaks sit in one strip across the top (it used to be a 300px right column that left
    // a third of the page empty beside the weekly bars); the calendar and bars then get the full width.
    var unit = function (n) { return n === 1 ? 'wk' : 'wks'; };
    // one heading per question, with small chart titles under it, as "When do I train?" has (owner, 19 Dec)
    els.view.appendChild(chartTitle('Q2', 'Am I ', 'consistent', '?'));
    els.view.appendChild(h('h3', { cls: 'csub', text: TGT ? 'Weeks on target' : 'Weeks trained' }));
    // One square per complete week, oldest first (owner, 18 Dec: it replaced a ring, which gave the count three
    // times over but couldn't show when the misses fell).
    els.view.appendChild(h('div', { cls: 'cons-strip' }, [
      h('div', { cls: 'cs-item cs-weeks' }, [
        h('div', { cls: 'lbl', text: 'Weeks with ' + tgtRule() }),
        h('div', { cls: 'big' }, [String(on), h('span', { cls: 'unit', text: '/ ' + complete.length + (complete.length ? ' · ' + Math.round(on / complete.length * 100) + '%' : '') })]),
        h('div', { cls: 'scroll-x latest wk-scroll' }, weekSquares(complete)),
        legend((TGT ? [{ color: 'var(--good)', label: 'On target (' + TARGET + '+ workouts)' }, { shape: 'half', color: 'var(--bad)', label: 'Missed (under ' + TARGET + ')' }] : [{ color: 'var(--good)', label: 'Trained' }, { color: 'var(--context)', label: 'No workouts' }])
          .concat(STRETCH !== null ? [{ shape: 'star', color: 'var(--good-text)', label: stretch + ' stretch (' + STRETCH + '+)' }] : []))]),
      // the streak rule is an explanation behind each label (owner, 19 Dec: it was a four-line note on phones)
      h('div', { cls: 'cs-item' }, [h('div', { cls: 'lbl' }, explain(h('span', { text: 'Current streak' }), J('streak')[0], J('streak')[1])), h('div', { cls: 'big' }, [String(st.current), h('span', { cls: 'unit', text: unit(st.current) })])]),
      h('div', { cls: 'cs-item' }, [h('div', { cls: 'lbl' }, explain(h('span', { text: 'Longest streak' }), J('streak')[0], J('streak')[1])), h('div', { cls: 'big' }, [String(st.longest), h('span', { cls: 'unit', text: unit(st.longest) })])])
    ]));

    var left = h('div');
    els.view.appendChild(left);
    left.appendChild(h('h3', { cls: 'csub', text: 'Training days' }));
    left.appendChild(calendarLegend(r));
    // calendar and weekly bars share one week grid. When the range is long each scrolls sideways, and the two
    // scrollers move together (data-sync), so a week's days still sit straight above its bar. The bars' title
    // sits between them, outside both, so it never moves (it used to be pinned inside one scroller and jumped).
    // When they scroll, the day labels (Mon–Sun) and the bars' "Week" title stay pinned on the left, outside the
    // scrollers, and the charts are drawn without their label column.
    var grid = weekGrid(r, widthOf(left)), pinned = grid.W > widthOf(left);
    var gridIn = grid;
    if (pinned) { gridIn = {}; for (var gk in grid) gridIn[gk] = grid[gk]; gridIn.labelW = 0; gridIn.W = grid.W - grid.labelW; }
    var weekRow = function (pin, chart) {
      var sc = h('div', { cls: 'scroll-x latest', 'data-sync': 'weeks' }, chart);
      return pinned ? h('div', { cls: 'pin-row' }, [pin, sc]) : sc;
    };
    left.appendChild(weekRow(pinned ? dayLabels(r, grid) : null, calendar(r, null, gridIn)));
    left.appendChild(h('h3', { cls: 'csub', text: 'Workouts per week' }));
    left.appendChild(weekLegend(r));
    var barsH = 190, weekPin = null;
    if (pinned) { weekPin = svgBox(grid.labelW, barsH, ''); weekPin.setAttribute('aria-hidden', 'true'); weekPin.appendChild(axisTitle(0, barsH - 6, 'Week')); }
    left.appendChild(weekRow(weekPin, weeklyBars(r, null, barsH, gridIn)));
    if (state.focus !== 'all') left.appendChild(h('p', { cls: 'note', text: 'The weekly target counts every workout, so the weekly bars, the weeks on target and the streaks ignore the ' + state.focus + ' filter. The calendar and the time-of-day charts show ' + state.focus + ' workouts only.' }));

    var tod = timeOfDay(r);

    var pw = complete.length ? (weeks.reduce(function (a, k) { return a + (k.partial ? 0 : k.n); }, 0) / complete.length) : 0;
    return r.phrase.replace(/ \([^)]*workouts only\)$/, '') + (TGT ? ': you were on target **' : ': you trained in **') + on + ' of ' + complete.length + '** week' + (complete.length === 1 ? '' : 's') + ' (' + f1(pw) + ' workouts a week). Current streak **' + st.current + ' week' + (st.current === 1 ? '' : 's') + '**; longest **' + st.longest + '**.' +
      (tod ? ' ' + tod : '');
  }

  // ---------------------------------------------------------------- time of day ("When do I train?")
  // Follows the focus filter (it's about the workouts themselves, not the weekly target).
  function fClock(hour) { var hh = Math.floor(hour) % 24, mm = Math.round((hour - Math.floor(hour)) * 60); if (mm === 60) { hh = (hh + 1) % 24; mm = 0; } return fTime('0000-00-00 ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm); }
  function fHour(hh) { hh = ((hh % 24) + 24) % 24; return hh === 0 ? '12 am' : hh === 12 ? '12 pm' : hh < 12 ? hh + ' am' : (hh - 12) + ' pm'; }
  function median(vals) { if (!vals.length) return null; var v = vals.slice().sort(function (a, b) { return a - b; }), m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; }
  function quantile(vals, q) { var v = vals.slice().sort(function (a, b) { return a - b; }); if (!v.length) return null; var i = (v.length - 1) * q, lo = Math.floor(i); return v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (i - lo); }
  // The time-of-day charts share one hour scale (owner, 19 Dec), so each row of the day x time grid is exactly
  // as tall as its slot's band in the start-time chart beside it. The clock runs midnight to midnight, but only
  // from Morning to Evening (7 am – 9 pm) unless the lifter trains earlier or later: then Early morning (and Late
  // night) or Night join. T: the space above the plot (the grid's weekday names); B: below (dates or totals).
  function todLayout(cur) {
    var used = function (id) { return cur[id].n > 0; };
    var y0 = used('late') ? 0 : used('early') ? 4 : 7, y1 = used('night') ? 24 : 21;
    var T = 22, PH = Math.max(210, (y1 - y0) * 15), B = 22;
    return { y0: y0, y1: y1, T: T, PH: PH, H: T + PH + B, y: lin(y0, y1, T, T + PH),
      slots: SLOTS.filter(function (sl) { return sl.to > y0 && sl.from < y1; }) };
  }
  function slotStats(list) {
    var out = {};
    SLOTS.forEach(function (sl) { out[sl.id] = { slot: sl, n: 0, dur: 0, nd: 0, sets: 0, list: [] }; });
    list.forEach(function (w) { var o = out[w.slot.id]; o.n++; o.sets += w.workingSets; o.list.push(w); if (w.dur !== null) { o.dur += w.dur; o.nd++; } });
    return out;
  }

  function timeOfDay(r) {
    var ws = workoutsIn(r.start, r.end), prevWs = r.hasPrev ? workoutsIn(r.prevStart, r.prevEnd) : null;
    var sec = h('section', { cls: 'tod' });
    els.view.appendChild(sec);
    sec.appendChild(chartTitle('Q2', 'When do I ', 'train', '?'));
    // one short line (owner, 19 Dec): the charts' lines show each slot's hours, and each slot's tip names them
    sec.appendChild(h('p', { cls: 'note', style: 'margin-top:0', text: 'Start times, in your local time.' }));
    if (!ws.length) { sec.appendChild(h('p', { cls: 'note', text: 'No workouts in this range.' })); return null; }

    var cur = slotStats(ws), prev = prevWs ? slotStats(prevWs) : null;
    var top = SLOTS.map(function (sl) { return cur[sl.id]; }).sort(function (a, b) { return b.n - a.n; })[0];

    // Two views of the same start times: when, over the range (timeline), and which weekday and slot (matrix).
    // Both run the slots top to bottom (owner, 19 Dec), and the matrix's right column holds each slot's total
    // against the prior period, so no separate slot chart.
    var grid = h('div', { cls: 'grid-tod' }), left = h('div'), right = h('div');
    grid.appendChild(left); grid.appendChild(right);
    sec.appendChild(grid);

    left.appendChild(h('h3', { cls: 'csub', text: 'Start time of every workout' }));
    left.appendChild(legend([{ color: 'var(--good)', label: 'Workout (click to open)' }, { shape: 'line', color: 'var(--text)', label: 'Typical start', tip: 'typical' }]));
    var L = todLayout(cur);
    left.appendChild(startTimeline(r, ws, widthOf(left), cur, L));

    right.appendChild(h('h3', { cls: 'csub', text: 'Which days, at which time?' }));
    right.appendChild(legend(['Workouts', { shape: 'ramp' }, { shape: 'sq', outline: true, label: 'None' }]));
    right.appendChild(dayTimeMatrix(ws, widthOf(right, 360), cur, prev, prevWs ? prevWs.length : 0, r, L));

    // the busiest slot and its own typical start (one median over all workouts misled when training is split, owner 18 Dec)
    var share = Math.round(top.n / ws.length * 100), topMed = median(top.list.map(function (q) { return q.hour; }));
    return 'Most workouts start **' + ({ late: 'late at night', early: 'in the early morning', lunch: 'at lunch', night: 'at night' }[top.slot.id] || 'in the ' + top.slot.label.toLowerCase()) + '** (' + share + '%), typically around **' + fClock(topMed) + '**.';
  }

  // Every workout as a dot (date x start time), the time slots split by thin dividers, and in the right margin
  // each slot's typical (median) start with the middle half of its starts as a bar. One median for all workouts
  // used to sit there: for someone who trains at 6 am or 6 pm it landed on 9 am, a time they never train, so each
  // slot gets its own (owner, 18 Dec). The slots used to alternate shading; dividers do it without banding.
  function startTimeline(r, ws, w, cur, L) {
    // Slot names sit in the left margin under their edge's hour when wide. Narrow (phones) has none (owner, 19 Dec):
    // the hours on the lines mark each band, and the grid below names the slots. Inside the plot the names sat on
    // dots, and short ones in the margin (Morn, Aft) read badly. Every slot edge is a
    // line from the left edge to the plot's right, with its hour on it (owner, 19 Dec). The hours follow L, the
    // scale the grid shares (todLayout).
    var wide = w >= 560;
    var pad = { l: wide ? 118 : 46, r: w < 480 ? 80 : 100, t: L.T, b: L.H - L.T - L.PH }, hgt = L.H;  // r: room for the bar and "11:53 am"
    var y0 = L.y0, y1 = L.y1, y = L.y, x = lin(r.start - 0.5, r.end + 0.5, pad.l, w - pad.r);
    var marks = SLOTS.map(function (sl) {
      var list = cur[sl.id].list, hh = list.map(function (q) { return q.hour; });
      return { sl: sl, n: list.length, med: median(hh), q1: quantile(hh, 0.25), q3: quantile(hh, 0.75) };
    }).filter(function (m) { return m.n; });
    var svg = svgBox(w, hgt, 'Start time of each workout. Typical start: ' + marks.map(function (m) { return m.sl.label + ' ' + fClock(m.med); }).join(', ') + '.');
    var labels = [], edges = [];
    SLOTS.forEach(function (sl) {
      var a = Math.max(sl.from, y0), b = Math.min(sl.to, y1);
      if (b <= a) return;
      edges.push(a);
      if (wide) labels.push(s('text', { x: 0, y: y(a) + 17, text: sl.label, style: 'font-size:12px;fill:var(--text)' }));
    });
    // the edges (the top one too; the bottom is the date axis), then each edge's hour on a halo over its line
    // the lines start at the left edge where a slot name sits there; without names they start after the hour, so
    // a stub before "7 am" can't read as a minus sign (owner, 19 Dec)
    edges.forEach(function (e) { svg.appendChild(s('line', { x1: wide ? 0 : pad.l - 2, x2: w - pad.r, y1: y(e), y2: y(e), stroke: 'var(--rule)' })); });
    xAxis(svg, x, r.start, r.end, hgt - pad.b, w - pad.r);
    // the last hour sits just above the date axis, clear of the month labels under it
    edges.concat([y1]).forEach(function (e) { svg.appendChild(s('text', { x: pad.l - 6, y: e === y1 ? y(e) - 3 : y(e) + 4, 'text-anchor': 'end', text: fHour(e), style: 'paint-order:stroke;stroke-width:5px;stroke-linejoin:round;stroke:var(--bg)' })); });
    labels.forEach(function (t) { svg.appendChild(t); });
    ws.forEach(function (q) {
      var c = s('circle', { cx: x(q.d), cy: y(q.hour), r: 3.5, fill: 'var(--good)', 'fill-opacity': 0.7, stroke: 'var(--bg)', 'stroke-width': 0.8 });
      svg.appendChild(c);
      interact(c, function () { return [fDateLong(q.d) + ' · ' + q.label, 'Started ' + fTime(q.start), q.slot.label + ' · ' + f0(q.dur) + ' min · ' + q.workingSets + ' working sets']; },
        function () { openDetail(q.id); }, fDate(q.d) + ', started ' + fTime(q.start));
    });
    // margin: each slot's middle half (bar, 4+ workouts) and typical start (tick and time). Labels keep 14px apart.
    var bx = w - pad.r + 8, lastY = -1e9;
    marks.forEach(function (m) { m.ly = Math.max(y(m.med) + 4, lastY + 14); lastY = m.ly; });
    for (var k = marks.length - 1, lim = hgt - pad.b; k >= 0; k--) { if (marks[k].ly > lim) marks[k].ly = lim; lim = marks[k].ly - 14; }
    marks.forEach(function (m) {
      if (m.n >= 4) svg.appendChild(s('rect', { x: bx, y: y(m.q1), width: 6, height: Math.max(2, y(m.q3) - y(m.q1)), rx: 2, fill: 'var(--ramp-1)' }));
      svg.appendChild(s('line', { x1: bx - 3, x2: bx + 9, y1: y(m.med), y2: y(m.med), stroke: 'var(--text)', 'stroke-width': 2 }));
      svg.appendChild(s('text', { x: bx + 13, y: m.ly, text: fClock(m.med), style: 'fill:var(--text);font-weight:700;font-size:12px' }));
      var top = Math.min(y(m.n >= 4 ? m.q1 : m.med), m.ly - 12) - 3, bot = Math.max(y(m.n >= 4 ? m.q3 : m.med), m.ly + 2) + 3;
      var mh = s('rect', { cls: 'hit', x: bx - 4, y: top, width: pad.r - 4, height: bot - top });
      interact(mh, function () { return [m.sl.label + ' · ' + m.sl.range, m.n + ' workout' + (m.n === 1 ? '' : 's') + ' (' + Math.round(m.n / ws.length * 100) + '%)', 'Typical start ' + fClock(m.med), m.n >= 4 ? 'Middle half ' + fClock(m.q1) + ' – ' + fClock(m.q3) : null]; },
        null, m.sl.label + ', typical start ' + fClock(m.med));
      svg.appendChild(mh);
    });
    return svg;
  }

  // Slot x weekday counts (owner, 19 Dec: slots run top to bottom, as in the start-time chart beside it). The right
  // column totals each slot with its share and a grey signed change on the prior period (a shift in time of day
  // is neither good nor bad); the bottom row totals each weekday.
  function dayTimeMatrix(ws, w, cur, prev, prevTotal, r, L) {
    var cells = {}, perDay = [0, 0, 0, 0, 0, 0, 0];
    ws.forEach(function (q) { var k = wdow(q.d) + '|' + q.slot.id; (cells[k] = cells[k] || []).push(q); perDay[wdow(q.d)]++; });
    var bins = terciles(Object.keys(cells).map(function (k) { return cells[k].length; }));
    var total = ws.length, pctOf = function (n) { return (total ? Math.round(n / total * 100) : 0) + '%'; };
    var gap = 3, tw = function (t, wt) { return textW(t, 12, wt) * 1.06; };
    // right column: "14 · 41%" then the change; it drops the share if the cells would get too narrow
    // The right column is each slot's share of workouts, with its change in percentage points on the prior
    // period in grey (owner, 19 Dec: the spread over the day matters, not the count, which is in the tip).
    var pts = function (sl) {
      var d = Math.round(cur[sl.id].n / total * 100 - (prevTotal ? prev[sl.id].n / prevTotal * 100 : 0));
      return d === 0 ? '±0 pts' : (d > 0 ? '+' : '−') + Math.abs(d) + ' pts';
    };
    var rightW = function () {
      return 10 + Math.max.apply(null, L.slots.map(function (sl) { return tw(pctOf(cur[sl.id].n), 700) + (prev ? 6 + tw(pts(sl)) : 0); }).concat([tw(total + ' workouts')]));
    };
    var full = 8 + Math.max.apply(null, L.slots.map(function (sl) { return tw(sl.label); }));
    var shortL = 8 + Math.max.apply(null, L.slots.map(function (sl) { return tw(sl.short); }));
    var cwOf = function (lw, rw) { return Math.min(64, Math.floor((w - lw - rw - 10 + gap) / 7) - gap); };  // 10: the gap before the totals
    var labelW = full, R = rightW();
    if (cwOf(labelW, R) < 34) labelW = shortL;
    var cw = Math.max(22, cwOf(labelW, R)), gridR = labelW + 7 * (cw + gap) - gap, rx = gridR + 10;
    // Side by side (desktop), rows follow the start-time chart's hour scale (L), so each sits level with its band.
    // Stacked (under 1024px, as .grid-tod), that tie is lost, so rows are all one height (owner, 19 Dec).
    var even = window.matchMedia('(max-width: 1023px)').matches, evenH = 28;
    var rowTop = function (sl, j) { return even ? L.T + j * (evenH + gap) : L.y(sl.from) + gap / 2; };
    var rowH = function (sl) { return even ? evenH : L.y(sl.to) - L.y(sl.from) - gap; };
    var gridB = even ? L.T + L.slots.length * (evenH + gap) - gap + 1.5 : L.T + L.PH, by = gridB + 5, H = gridB + (L.H - L.T - L.PH);
    var W = Math.ceil(rx + R);
    var svg = svgBox(W, H, 'Workouts by time of day and weekday, with totals per time of day and per weekday');
    DAYS.forEach(function (dl, i) { svg.appendChild(s('text', { x: labelW + i * (cw + gap) + cw / 2, y: L.T - 8, 'text-anchor': 'middle', text: dl, style: 'font-size:12px' })); });
    // the header says what the grey numbers are when the column has room ("vs prior"), else just "Total"
    svg.appendChild(s('text', { x: rx, y: L.T - 8, text: prev && tw('Share · vs prior') <= R + 8 ? 'Share · vs prior' : 'Share', style: 'font-size:12px' }));
    L.slots.forEach(function (sl, j) {
      var y0 = rowTop(sl, j), ch = rowH(sl), c = cur[sl.id], p = prev ? prev[sl.id] : null;
      svg.appendChild(s('text', { x: 0, y: y0 + ch / 2, 'dominant-baseline': 'central', text: labelW === full ? sl.label : sl.short, style: 'font-size:12px' }));
      DAYS.forEach(function (dl, i) {
        var list = cells[i + '|' + sl.id] || [], x0 = labelW + i * (cw + gap);
        if (!list.length) { svg.appendChild(s('rect', { x: x0 + 0.5, y: y0 + 0.5, width: cw - 1, height: ch - 1, rx: 3, fill: 'none', stroke: 'var(--rule)' })); return; }
        var n = list.length, step = n <= bins[0] ? 1 : n <= bins[1] ? 2 : 3;
        var rc = s('rect', { x: x0, y: y0, width: cw, height: ch, rx: 3, fill: 'var(--ramp-' + step + ')' });
        svg.appendChild(rc);
        svg.appendChild(s('text', { x: x0 + cw / 2, y: y0 + ch / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', text: n, style: 'pointer-events:none;font-size:12px;fill:var(--ramp-' + step + '-text)' }));
        var mh = median(list.map(function (q) { return q.hour; }));
        interact(rc, function () { return [DOW[i] + ' · ' + sl.label, n + ' workout' + (n === 1 ? '' : 's'), 'Typical start ' + fClock(mh) + ' · ' + Math.round(n / perDay[i] * 100) + '% of ' + DOW[i] + ' workouts']; },
          function () { openPicker(DOW[i] + ' · ' + sl.label, n + ' workout' + (n === 1 ? '' : 's') + ', ' + sl.range, list); }, DOW[i] + ' ' + sl.label + ', ' + (n === 1 ? '1 workout. Opens it.' : n + ' workouts. Opens a list of them.'));
      });
      // the slot's total, share and change
      var tt = s('text', { x: rx, y: y0 + ch / 2, 'dominant-baseline': 'central', style: 'font-size:12px' }, [
        s('tspan', { text: pctOf(c.n), style: 'fill:var(--text);font-weight:700' })].concat(p ? [s('tspan', { text: '  ' + pts(sl) })] : []));
      svg.appendChild(tt);
      var hit = s('rect', { cls: 'hit', x: rx - 4, y: y0, width: R, height: ch });
      interact(hit, function () {
        return [sl.label + ' · ' + sl.range, c.n + ' workout' + (c.n === 1 ? '' : 's') + ' (' + pctOf(c.n) + ')',
          c.n ? 'Avg ' + f0(c.nd ? c.dur / c.nd : null) + ' min, ' + f0(c.sets / c.n) + ' working sets' : null,
          p ? 'Prior ' + fWeeks(r.weeks) + ': ' + p.n + ' (' + (prevTotal ? Math.round(p.n / prevTotal * 100) : 0) + '%)' : null];
      }, c.list.length ? function () { openPicker(sl.label + ' · all weekdays', c.n + ' workout' + (c.n === 1 ? '' : 's') + ', ' + sl.range, c.list); } : null, sl.label + ' total, ' + c.n + ' workouts' + (p ? ', prior period ' + p.n : ''));
      svg.appendChild(hit);
    });
    // bottom row: workouts per weekday, and the overall total
    svg.appendChild(s('line', { x1: 0, x2: W, y1: gridB + 2, y2: gridB + 2, stroke: 'var(--rule)' }));
    // each weekday's share of workouts, like the slots' shares on the right (owner, 19 Dec); counts are in the tips
    svg.appendChild(s('text', { x: 0, y: by + 9, text: 'Share', style: 'fill:var(--text);font-weight:700;font-size:12px' }));
    DAYS.forEach(function (dl, i) { svg.appendChild(s('text', { x: labelW + i * (cw + gap) + cw / 2, y: by + 9, 'text-anchor': 'middle', text: pctOf(perDay[i]), style: 'fill:var(--text);font-weight:700;font-size:12px' }));
      var dh = s('rect', { cls: 'hit', x: labelW + i * (cw + gap), y: gridB + 3, width: cw, height: H - gridB - 3 });
      interact(dh, function () { return [DOW[i], perDay[i] + ' workout' + (perDay[i] === 1 ? '' : 's') + ' (' + pctOf(perDay[i]) + ' of ' + total + ')']; }, null, DOW[i] + ', ' + perDay[i] + ' workouts, ' + pctOf(perDay[i]));
      svg.appendChild(dh);
    });
    svg.appendChild(s('text', { x: rx, y: by + 9, text: total + ' workouts', style: 'font-size:12px' }));  // the base the shares are of
    return svg;
  }

  function dayData() {
    var byDay = {};
    M.workouts.forEach(function (w) { if (!fw(w)) return; var o = byDay[w.d] || (byDay[w.d] = { sets: 0, list: [] }); o.sets += w.workingSets; o.list.push(w); });
    return byDay;
  }
  // three ramp steps split at the terciles of the values shown, so each step is used
  function terciles(vals) {
    vals = vals.filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });
    if (!vals.length) return [1, 2];
    return [vals[Math.floor((vals.length - 1) / 3)], vals[Math.floor((vals.length - 1) * 2 / 3)]];
  }
  function rampColor(v, bins) {
    return v <= bins[0] ? 'var(--ramp-1)' : v <= bins[1] ? 'var(--ramp-2)' : 'var(--ramp-3)';
  }
  // The calendar's three colour steps: working sets per day, fixed for everyone at under 10, 10–19 and 20+
  // (owner, 19 Dec). Thirds of each lifter's own days could give steps like "≤14 · 15 · 16+", so near-identical days got
  // different colours, and collapsed to two steps for lifters whose days are all alike.
  var CAL_BINS = [9, 19];
  function calBins() { return CAL_BINS; }
  // The steps are labelled in sets (owner, 18 Dec), and the key fits one line on a phone: "click a day" lives in
  // the explanation behind "Sets a day".
  function calendarLegend(r) {
    var b = calBins(), steps = [{ c: 1, t: '<' + (b[0] + 1) }, { c: 2, t: (b[0] + 1) + '–' + b[1] }, { c: 3, t: (b[1] + 1) + '+' }];
    // the steps sit close together as one scale; an empty square (a rest day) is explained behind "Sets a day"
    var lg = legend([{ text: 'Sets', tip: 'setsday' }].concat(steps.map(function (st) { return { shape: 'sq', color: 'var(--ramp-' + st.c + ')', label: st.t }; }), [wipKey(r)]).filter(Boolean));
    var grp = h('span', { cls: 'lg-steps' }), kids = [].slice.call(lg.children, 1, 1 + steps.length);
    kids.forEach(function (k) { grp.appendChild(k); });
    lg.insertBefore(grp, lg.children[1] || null);
    return lg;
  }
  function dayNames(svg, cellH, gap) {
    DAYS.forEach(function (l, i) { svg.appendChild(s('text', { x: 0, y: 18 + i * (cellH + gap) + cellH / 2, 'dominant-baseline': 'central', text: l, style: 'font-size:12px' })); });
  }
  // the calendar's day labels on their own, pinned beside the calendar when it scrolls (same rows as calendar())
  function dayLabels(r, g) {
    var cellH = g.cellH || g.cell, gap = 3, H = 18 + 7 * (cellH + gap);
    var svg = svgBox(g.labelW, H, '');
    svg.setAttribute('aria-hidden', 'true');
    dayNames(svg, cellH, gap);
    return svg;
  }
  function calendar(r, w, grid) {
    var byDay = dayData();
    var g = grid || weekGrid(r, w);
    var w0 = g.w0, nW = g.nW, labelW = g.labelW, cell = g.cell, cellH = g.cellH || g.cell, gap = 3;
    var bins = calBins(r);
    var colX = function (col) { return labelW + col * g.slot + (g.slot - cell) / 2; };
    var W = g.W, gridH = 18 + 7 * (cellH + gap), H = gridH + (r.live ? WIP_LABEL_H : 0);
    var svg = svgBox(W, H, 'Calendar of training days');
    if (r.live) {
      wipRect(svg, labelW + (nW - 1) * g.slot + 1, 14, g.slot - 2, H - 14);  // I-41: the same band as the bar below
      wipColLabel(svg, labelW + (nW - 0.5) * g.slot, H - 3, W);
    }
    if (labelW) dayNames(svg, cellH, gap);
    var lastM = -1, lastLbl = null;
    for (var wk = 0; wk < nW; wk++) {
      var ws = w0 + wk * 7, m = new Date((ws + 6) * 864e5).getUTCMonth();
      if (m !== lastM) {
        // On narrow grids a part-month first column put "Sep" and "Oct" on top of each other: keep the later one.
        if (lastLbl && colX(wk) - lastLbl.x < 30) svg.removeChild(lastLbl.el);
        lastLbl = { x: colX(wk), el: svg.appendChild(s('text', { x: colX(wk), y: 11, text: MON[m], style: 'font-size:12px' })) };
        lastM = m;
      }
      for (var dd = 0; dd < 7; dd++) {
        (function (day, col, row) {
          if (day < r.start || day > r.viewEnd) return;
          var x0 = colX(col), y0 = 18 + row * (cellH + gap);
          // the days still to come in the week in progress: a dashed outline
          if (day > M.today) { svg.appendChild(s('rect', { x: x0 + 0.5, y: y0 + 0.5, width: cell - 1, height: cellH - 1, rx: 2, fill: 'none', stroke: 'var(--rule)', 'stroke-dasharray': '3 2' })); return; }
          var o = byDay[day];
          if (!o) { svg.appendChild(s('rect', { x: x0 + 0.5, y: y0 + 0.5, width: cell - 1, height: cellH - 1, rx: 2, fill: 'none', stroke: 'var(--rule)' })); return; }
          var n = o.list.length, step = function (q) { return rampColor(q.workingSets, bins); };
          // Colour is per workout (owner, 19 Dec): a split day's parts each take their own workout's step, so two
          // 12-set sessions don't add up to one dark "20+" day. A crowded day (4+ workouts, or 3 in a cell too small
          // for readable bands) is one square in its biggest workout's step, with the count on it; it opens a list.
          var crowded = n >= 4 || (n === 3 && cellH < 18);
          var big = o.list.reduce(function (a, q) { return q.workingSets > a.workingSets ? q : a; });
          var rc = s('rect', { x: x0, y: y0, width: cell, height: cellH, rx: 2, fill: n === 1 || crowded ? step(big) : 'none' });
          svg.appendChild(rc);
          if (crowded) {
            if (cell >= 14) svg.appendChild(s('text', { x: x0 + cell / 2, y: y0 + cellH / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', text: String(n),
              style: 'font-size:' + (cellH >= 20 ? 12 : 10) + 'px;font-weight:700;pointer-events:none;fill:var(--ramp-' + (big.workingSets <= bins[0] ? 1 : big.workingSets <= bins[1] ? 2 : 3) + '-text)' }));
            var line = function (q) { return q.label + ' · ' + fTime(q.start) + ' · ' + q.workingSets + ' sets'; };
            interact(rc, function () { return [fDateLong(day) + ' · ' + n + ' workouts', o.list.map(line).join(' / '), 'Coloured by the biggest: ' + big.workingSets + ' sets']; },
              function () { openPicker(fDateLong(day), n + ' workouts, ' + o.sets + ' working sets', o.list); }, fDate(day) + ', ' + n + ' workouts. Opens a list of them.');
            return;
          }
          if (n === 1) {
            interact(rc, function () { return [fDateLong(day), o.sets + ' working sets', o.list.map(function (q) { return q.label + ' · ' + fTime(q.start) + ' · ' + f0(q.dur) + ' min'; }).join(' / ')]; },
              function () { openDetail(o.list[0].id); }, fDate(day) + ', ' + o.sets + ' working sets');
            return;
          }
          // Two or three workouts that day: the square is split so each part shows and opens its own workout. Two
          // split on the diagonal (earliest top-left); three in bands (earliest on top).
          var part = cellH / n, x1 = x0 + cell, y1 = y0 + cellH;
          if (n === 2) svg.appendChild(s('line', { x1: x1, y1: y0, x2: x0, y2: y1, stroke: 'var(--bg)', 'stroke-width': 1.5, style: 'pointer-events:none' }));
          else for (var j = 1; j < n; j++) svg.appendChild(s('rect', { x: x0, y: y0 + j * part - 0.75, width: cell, height: 1.5, fill: 'var(--bg)', style: 'pointer-events:none' }));
          o.list.forEach(function (q, j) {
            var bh = n === 2
              ? s('path', { cls: 'hit', d: j === 0 ? 'M' + x0 + ',' + y0 + 'H' + x1 + 'L' + x0 + ',' + y1 + 'Z' : 'M' + x1 + ',' + y0 + 'V' + y1 + 'H' + x0 + 'Z' })
              : s('rect', { cls: 'hit', x: x0, y: y0 + j * part, width: cell, height: part });
            // the part's own colour, drawn under the dividers
            svg.insertBefore(n === 2 ? s('path', { d: bh.getAttribute('d'), fill: step(q) }) : s('rect', { x: x0, y: y0 + j * part, width: cell, height: part, fill: step(q) }), rc.nextSibling);
            interact(bh, function () { return [fDateLong(day) + ' · workout ' + (j + 1) + ' of ' + n, q.workingSets + ' working sets (this workout)', q.label + ' · ' + fTime(q.start) + ' · ' + f0(q.dur) + ' min', o.sets + ' working sets that day']; },
              function () { openDetail(q.id); }, fDate(day) + ', workout ' + (j + 1) + ' of ' + n + ', ' + q.label);
            svg.appendChild(bh);
          });
        })(ws + dd, wk, dd);
      }
    }
    return svg;
  }
  // The weeks-on-target strip: one square per complete week, oldest first, teal or coral, ★ above stretch weeks.
  // Squares shrink to fit about 340px (a year of weeks still fits); each one's tip gives its week.
  function weekSquares(weeks) {
    // one size for every range (owner, 22 Dec: on long ranges the squares shrank to slivers on a phone); a long
    // range scrolls sideways instead, opening on the latest week, like the calendar and the weekly bars
    var n = weeks.length, gap = 2, sz = 10, star = STRETCH !== null ? 11 : 0;
    var W = Math.max(1, n * (sz + gap) - gap), H = sz + star;
    var svg = svgBox(W, H, n ? weeks.filter(function (k) { return k.n >= THRESH; }).length + ' of ' + n + (TGT ? ' complete weeks on target' : ' complete weeks with a workout') + ', oldest first' : 'No complete weeks');
    svg.classList.add('wk-squares');
    weeks.forEach(function (k, i) {
      var st = weekStatus(k.n), x0 = i * (sz + gap);
      // a missed week is a half-height square as well as coral (I-107): it fell short; the full cell stays the hover target
      var half = st === 'missed' && TGT ? Math.ceil(sz / 2) : 0;
      svg.appendChild(s('rect', { x: x0, y: star + half, width: sz, height: sz - half, rx: sz >= 8 ? 2 : 0.5, fill: st === 'missed' ? (TGT ? 'var(--bad)' : 'var(--context)') : 'var(--good)' }));
      var rc = s('rect', { cls: 'hit', x: x0, y: star, width: sz, height: sz });
      svg.appendChild(rc);
      if (star && st === 'stretch') svg.appendChild(s('text', { x: x0 + sz / 2, y: 9, 'text-anchor': 'middle', text: '★', style: 'fill:var(--good-text);font-size:10px;pointer-events:none' }));
      interact(rc, function () { var wd = statusWord(st, false, k.n); return ['Week of ' + fDate(k.start), k.n + ' workout' + (k.n === 1 ? '' : 's'), wd]; }, null, 'Week of ' + fDate(k.start) + ', ' + k.n + ' workouts');
    });
    return svg;
  }

  // ======================================================================== BALANCE (Q3)
  // horizontal bar with a rounded data end
  function hbar(x0, len, y0, bh, round) {
    var r = round ? Math.min(4, len, bh / 2) : 0;
    return 'M' + x0 + ',' + y0 + 'H' + (x0 + len - r) + 'Q' + (x0 + len) + ',' + y0 + ' ' + (x0 + len) + ',' + (y0 + r) +
      'V' + (y0 + bh - r) + 'Q' + (x0 + len) + ',' + (y0 + bh) + ' ' + (x0 + len - r) + ',' + (y0 + bh) + 'H' + x0 + 'Z';
  }
  // Paired bars per muscle group: primary (solid) + secondary credit (lighter, after a 2px gap); previous period thin bar.
  // opts.gapAfter: leave a row after that many bars, with opts.gapText in it (the overview skips the middle groups)
  function muscleBars(arr, prevMap, metric, w, compact, opts) {
    var rowH = compact ? 22 : 34, labelW = Math.min(120, w * 0.3), right = 8;
    // gaps: [{ after: i, text }] puts a "⋯ n more groups" row before arr[i] (opts.gapAfter/gapText for one)
    var gaps = opts ? (opts.gaps || (opts.gapAfter ? [{ after: opts.gapAfter, text: opts.gapText }] : [])) : [];
    var rowOf = function (i) { return i + gaps.filter(function (q) { return i >= q.after; }).length; };
    var hgt = (arr.length + gaps.length) * rowH + 4;
    var svg = svgBox(w, hgt, (metric === 'sets' ? 'Working sets' : 'Volume') + ' by muscle group' + (state.secondary ? ', secondary muscles at half credit' : ', primary muscle only'));
    var maxV = Math.max.apply(null, arr.map(function (g) { return Math.max(mval(g, metric), prevMap ? mval(prevMap[g.name], metric) : 0); }).concat([1]));
    var x = lin(0, maxV, 0, w - labelW - right - 48);
    gaps.forEach(function (q, k) { svg.appendChild(s('text', { x: labelW, y: (q.after + k) * rowH + 2 + 10, text: q.text, style: 'font-size:12px;font-style:italic' })); });
    var root = svg;
    arr.forEach(function (g, i) {
      var svg = root.appendChild(s('g', { 'data-hl': g.name }));
      var y0 = rowOf(i) * rowH + 2, bh = compact ? 12 : 16;
      var pv = mval(g, metric, 'primary'), sv = mval(g, metric, 'secondary'), tot = pv + sv;
      var p = prevMap ? prevMap[g.name] : null, ptot = prevMap ? mval(p, metric) : null;
      var pl = pv > 0 ? Math.max(1, x(pv)) : 0, sl = sv > 0 ? Math.max(1, x(sv)) : 0;
      var val = metric === 'sets' ? fSets(tot) : f0(tot) + ' ' + WU, valLbl = metric === 'sets' ? val : fVolK(tot);  // I-94: the key gives the unit; I-104: the k form used elsewhere
      var mk = opts && opts.marks ? opts.marks[g.name] : null, lab = s('text', { x: labelW - 8, y: y0 + bh * 0.8, 'text-anchor': 'end', style: 'fill:var(--text);font-size:12px' });
      // the Overview marks the groups named as the biggest rise / drop below the chart
      // (in the colour of its figure below: teal for the rise, coral for the drop, no extra arrows)
      lab.appendChild(s('tspan', { text: g.name, style: mk ? 'font-weight:700;fill:var(--' + (mk === 'up' ? 'good' : 'bad') + '-text)' : null }));
      svg.appendChild(lab);
      if (pl) svg.appendChild(s('path', { d: hbar(labelW, pl, y0, bh, !sl), fill: 'var(--good)' }));
      var gapX = pl ? 2 : 0;
      if (sl) svg.appendChild(s('path', { d: hbar(labelW + pl + gapX, Math.max(1, sl - gapX), y0, bh, true), fill: 'var(--secondary)' }));
      var end = labelW + pl + sl;
      var inside = false;  // values sit just past the bar end: inside, they lost contrast on the fill
      svg.appendChild(s('text', { x: inside ? end - 5 : end + 4, y: y0 + bh * 0.78, 'text-anchor': inside ? 'end' : 'start', text: valLbl, style: 'font-size:12px;fill:' + (inside ? 'var(--on-good)' : 'var(--text)') }));
      // compact: the prior period as a thin bar just under the main one (owner, 18 Dec: a tick beside the value
      // label read as the bar's end). Its number is in the tooltip; the Balance tab labels it.
      if (prevMap && compact) svg.appendChild(s('rect', { x: labelW, y: y0 + bh + 2, width: ptot > 0 ? Math.max(1, x(ptot)) : 1, height: 3, rx: 1, fill: 'var(--text-muted)', opacity: 0.6 }));  // lighter than --context, which is faint on dark
      if (prevMap && !compact) {
        var ppl = ptot > 0 ? Math.max(1, x(ptot)) : 1;
        svg.appendChild(s('rect', { x: labelW, y: y0 + bh + 3, width: ppl, height: 5, rx: 1.5, fill: 'var(--context)' }));
      }
      var hit = s('rect', { cls: 'hit', x: 0, y: y0 - 2, width: w, height: rowH });
      interact(hit, function () {
        var u = metric === 'sets' ? ' sets' : ' ' + WU;
        var parts = (metric === 'sets' ? fSets(pv) : f0(pv)) + u + ' as primary' + (state.secondary ? ' + ' + (metric === 'sets' ? fSets(sv) : f0(sv)) + u + ' secondary (½ credit)' : '');
        return [g.name, val + (metric === 'sets' ? ' working sets' : ' volume'), parts, prevMap ? 'Prior period: ' + (metric === 'sets' ? fSets(ptot) : f0(ptot)) + u : null];
      }, null, g.name + ' ' + val);
      svg.appendChild(hit);
    });
    return svg;
  }

  // Focus mix (17 Dec 2026): the share of working sets in each group, this period vs the prior one. Sets, not
  // workouts, so a Push · Legs day adds to both by what was actually done. One colour, as for muscle groups
  // (design.md: groups are told apart by position and label, never by hue).
  function mixStats(a, b, allWorkouts) {
    var n = {}, total = 0;
    MIX.forEach(function (g) { n[g] = 0; });
    M.sets.forEach(function (st) {
      if (!inR(st.d, a, b) || !st.working || !(st.reps > 0 || st.secs > 0) || !(allWorkouts || fw(M.wById[st.wid]))) return;
      n[st.group]++; total++;
    });
    return { n: n, total: total };
  }
  var MIX_LABEL = { Other: 'Neutral' };
  // The push / pull / legs split (owner, 18 Dec): three small columns, each a group's share of all working sets
  // in big type with its change in percentage points below ("+3 pts", muted: a shift isn't good or bad), and
  // "vs prior" said once in the label. The lowest of the three is coral with "low" when it is under half the
  // highest. The change is the difference of the shown (rounded) shares, so the numbers on screen add up.
  function balanceSplit(r) {
    var m = mixStats(r.start, r.end); if (!m.total) return null;
    var pm = r.hasPrev ? mixStats(r.prevStart, r.prevEnd) : null;
    var v = MAIN_FOCI.map(function (g) { return { g: g, p: m.n[g] / m.total * 100, pp: pm && pm.total ? pm.n[g] / pm.total * 100 : null }; });
    if (!v.some(function (x) { return x.p > 0; })) return null;
    var hi = Math.max.apply(null, v.map(function (x) { return x.p; })), lo = v.reduce(function (a, x) { return x.p < a.p ? x : a; });
    var low = lo.p < hi / 2 ? lo.g : null, withPrev = v.some(function (x) { return x.pp !== null; });
    var cols = v.map(function (x) {
      var d = x.pp === null ? null : Math.round(x.p) - Math.round(x.pp);
      var dTxt = d === null ? null : d === 0 ? '±0' : (d > 0 ? '+' : '−') + Math.abs(d);
      // one line per group (owner, 18 Dec: columns took too much height): "Push 40% (+12)" with the change in a pill
      return h('span', { cls: 'sp-item' + (x.g === low ? ' low' : ''), 'data-hl': x.g }, [x.g + ' ', h('b', { text: f0(x.p) + '%' }),
        x.g === low ? h('span', { cls: 'sp-low', text: ' low' }) : null,
        dTxt ? h('span', { cls: 'pip', text: dTxt }) : null]);
    });
    return h('div', { cls: 'ov-split', title: 'Share of all working sets in the range. Core, cardio and neutral sets (raises, for example) make up the rest, so the three don’t add up to 100%.' +
      (withPrev ? ' The change is in percentage points: 40% to 43% is +3 pts.' : '') + (low ? ' ' + low + ' is under half of the biggest group.' : '') }, [
      h('div', { cls: 'lbl' }, ['Share of all working sets', withPrev ? ' · ' : '', withPrev ? explain(h('span', { text: 'change in points' }), J('points')[0], J('points')[1]) : null]),  // the key names the prior period (the full label wrapped on a phone)
      h('div', { cls: 'sp-row' }, cols)]);
  }
  // Which focus did I train, and how much? (I-86, 20 Dec): one row per focus group with two bar columns on their
  // own scales, workouts (a workout counts once for each group it trained) and share of all working sets, each
  // with the prior period as a thin bar under it, then when the group was last trained. It replaces the separate
  // workouts-per-focus and mix charts, which repeated the same rows one above the other. Wide: last trained is a
  // column; narrow: it sits under the group's name. One colour: groups are told apart by position and label.
  function focusTable(r, w) {
    var cur = focusStats(r.start, r.end), prev = r.hasPrev ? focusStats(r.prevStart, r.prevEnd) : null;
    // owner (20 Dec): the table always counts every workout. Under a focus filter it showed workouts unfiltered
    // but the share of sets filtered (Pull: 14 workouts, 0% of sets), and a focus filtered to itself answers
    // nothing; now the picked focus stands out and the rest fade back
    var mc = mixStats(r.start, r.end, true), mp = r.hasPrev ? mixStats(r.prevStart, r.prevEnd, true) : null;
    var picked = state.focus !== 'all' ? state.focus : null;
    var pct = function (m, g) { return m && m.total ? m.n[g] / m.total * 100 : 0; };
    var list = MIX.filter(function (g) { return cur[g].n || (prev && prev[g].n) || mc.n[g] || (mp && mp.n[g]) || (g !== 'Other' && lastOfFocus(g)); });
    // on a phone the name has a note under it ("last 6 days ago"), so a row needs 34px even with no prior bar (release QA, 21 Dec)
    var wide = w >= 560, rowH = prev ? 36 : wide ? 28 : 34, headH = 20, bh = 16;
    var labelW = wide ? Math.min(110, w * 0.14) : 92, lastW = wide ? 120 : 0, gap = wide ? 24 : 12, valW = 38;
    var colW = (w - labelW - lastW - gap * (wide ? 2 : 1) - 4) / 2;
    var x1 = labelW, x2 = labelW + colW + gap, x3 = x2 + colW + gap;
    var svg = svgBox(w, headH + list.length * rowH + 2, 'Workouts and share of working sets per focus group, this period and the prior one' + (wide ? ', and when each was last trained' : ''));
    var maxN = Math.max.apply(null, list.map(function (g) { return Math.max(cur[g].n, prev ? prev[g].n : 0); }).concat([1]));
    var maxP = Math.max.apply(null, list.map(function (g) { return Math.max(pct(mc, g), pct(mp, g)); }).concat([1]));
    var xn = lin(0, maxN, 0, colW - valW), xp = lin(0, maxP, 0, colW - valW);
    var head = function (x, t) { svg.appendChild(s('text', { x: x, y: 12, text: t, style: 'font-size:11px;font-weight:700;fill:var(--text-muted)' })); };
    head(x1, 'Workouts'); head(x2, 'Share of working sets'); if (wide) head(x3, 'Last trained');
    // one bar column: this period (solid, value after it) and the prior period (thin, its value after it)
    var rowG = null;  // the row being drawn: its bars go in its group, so a picked focus can fade the rest
    var col = function (x0, x, v, pv, txt, ptxt, y0) {
      var svg = rowG;
      var len = v ? Math.max(1, x(v)) : 0;
      if (len) svg.appendChild(s('path', { d: hbar(x0, len, y0, bh, true), fill: 'var(--good)' }));
      // owner (20 Dec): the value plain, as on the muscle bars, and the prior bar unlabelled (as on the Overview);
      // its figure is in the row's tooltip
      svg.appendChild(s('text', { x: x0 + len + 4, y: y0 + bh * 0.78, text: txt, style: 'font-size:12px;fill:var(--text)' }));
      if (pv === null) return;
      var pl = pv ? Math.max(1, x(pv)) : 1;
      svg.appendChild(s('rect', { x: x0, y: y0 + bh + 3, width: pl, height: 5, rx: 1.5, fill: 'var(--context)' }));
    };
    var root = svg;
    list.forEach(function (g, i) {
      var y0 = headH + i * rowH + 2, name = MIX_LABEL[g] || g, n = cur[g].n, v = pct(mc, g);
      var svg = rowG = root.appendChild(s('g', { 'data-hl': name, opacity: picked && g !== picked ? 0.4 : null }));
      var last = g === 'Other' ? null : lastOfFocus(g), lastTxt = g === 'Other' ? '' : last ? 'last ' + daysAgo(last.d) : 'last never';
      // sets but never a workout of this focus: e.g. a short treadmill warm-up, under the Cardio rule (QA, 20 Dec)
      var inOthers = g !== 'Other' && !last && mc.n[g] > 0;
      if (inOthers) lastTxt = 'only in other workouts';
      // Neutral is moves that are neither push nor pull, spread through other workouts: no workouts count of its own
      var neutralNoW = g === 'Other' && !n && !(prev && prev[g].n);
      if (wide) svg.appendChild(s('text', { x: labelW - 10, y: y0 + bh * 0.8, 'text-anchor': 'end', text: name, style: 'fill:var(--text);font-size:12px' }));
      else {
        svg.appendChild(s('text', { x: 0, y: y0 + 12, text: name, style: 'fill:var(--text);font-size:12px' }));
        if (lastTxt) svg.appendChild(s('text', { x: 0, y: y0 + 25, text: lastTxt, style: 'fill:var(--text-muted);font-size:10px' }));
      }
      if (neutralNoW) svg.appendChild(s('text', { x: x1, y: y0 + bh * 0.78, text: '–', style: 'font-size:11px;fill:var(--text-muted)' }));
      else col(x1, xn, n, prev ? prev[g].n : null, String(n), prev ? String(prev[g].n) : '', y0);
      col(x2, xp, v, mp ? pct(mp, g) : null, f0(v) + '%', mp ? f0(pct(mp, g)) + '%' : '', y0);
      if (wide && lastTxt) svg.appendChild(s('text', { x: x3, y: y0 + bh * 0.78, text: lastTxt.replace(/^last /, ''), style: 'font-size:11px;fill:var(--text-muted)' }));
      var hit = s('rect', { cls: 'hit', x: 0, y: y0 - 2, width: w, height: rowH });
      interact(hit, function () {
        return [name + ' · ' + r.label,
          (neutralNoW ? '' : n + ' workout' + (n === 1 ? '' : 's') + ' · ') + f0(v) + '% of working sets (' + mc.n[g] + ' of ' + mc.total + ')',
          prev ? 'Prior ' + fWeeks(r.weeks) + ': ' + (neutralNoW ? '' : prev[g].n + ' workouts · ') + f0(pct(mp, g)) + '%' : null,
          g === 'Other' ? 'Neutral: sets that are neither push, pull, legs, core nor cardio, such as lateral and front raises' : last ? 'Last: ' + fDateLong(last.d) + ' (' + last.title + ')' : inOthers ? 'No ' + name + ' workouts: these sets are short parts of other workouts, such as a warm-up' : 'Never trained',
          last ? 'Select to open it' : null];
      }, last ? function () { openDetail(last.id); } : null, name + ', ' + (neutralNoW ? '' : n + ' workouts, ') + f0(v) + ' percent of working sets' + (lastTxt ? ', ' + lastTxt : ''));
      svg.appendChild(hit);
    });
    return { svg: root, cur: mc, prev: mp };
  }
  // "1.2 : 1" (push sets per pull set), or null when either side is missing
  function pushPull(m) { return m && m.n.Push && m.n.Pull ? m.n.Push / m.n.Pull : null; }

  // a labelled segmented control: one choice of a few (radio semantics, arrow keys move the choice)
  function segControl(label, opts, cur, set) {
    var grp = h('div', { cls: 'segc', role: 'radiogroup', 'aria-label': label });
    opts.forEach(function (o, i) {
      var on = cur === o[0];
      grp.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), tabindex: on ? '0' : '-1', text: o[1],
        onclick: function () { if (!on) { set(o[0]); render(); } },
        onkeydown: function (ev) {
          var k = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
          if (!k) return;
          ev.preventDefault();
          // refocus this switch after the redraw, not the first with the same label: the Strength view has two
          // "Strength measure" switches on a phone (code review, 21 Dec)
          var sel = '.segc[aria-label="' + label + '"]', nth = Array.prototype.indexOf.call(document.querySelectorAll(sel), grp);
          set(opts[(i + k + opts.length) % opts.length][0]); render();
          var g = document.querySelectorAll(sel)[nth] || document.querySelector(sel), b = g && g.querySelector('[aria-checked="true"]'); if (b) b.focus();
        } }));
    });
    return h('div', { cls: 'ctl' }, [h('span', { cls: 'ctl-lbl', 'aria-hidden': 'true', text: label }), grp]);
  }
  // a labelled on/off switch
  function toggleControl(label, note, on, set) {
    return h('div', { cls: 'ctl' }, [
      h('button', { type: 'button', cls: 'toggle', role: 'switch', 'aria-checked': String(on), onclick: function () { set(!on); render(); } }, [
        h('span', { cls: 'track' }, h('span', { cls: 'knob' })),
        h('span', { cls: 'tg-txt' }, [label, note ? h('span', { cls: 'tg-note', text: note }) : null])
      ])
    ]);
  }

  function viewBalance(r) {
    // no sets with added weight in the range: volume is empty, so Balance counts sets and offers no Volume switch (QA, 20 Dec)
    var load = hasLoad(r), metric = load ? state.balanceMetric : 'sets';
    var cur = muscleStats(r.start, r.end), prev = r.hasPrev ? muscleStats(r.prevStart, r.prevEnd) : null;
    // muscles worked only this week keep a row (at 0 in the range) so the heatmap's week-in-progress column shows them
    var wipM = r.live ? muscleStats(r.wipStart, r.viewEnd) : {};
    var names = Object.keys(cur).concat(prev ? Object.keys(prev) : [], Object.keys(wipM)).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var arr = names.map(function (n) { return cur[n] || { name: n, sets: 0, volume: 0, secSets: 0, secVolume: 0 }; })
      .filter(function (g) { return mval(g, metric) > 0 || (prev && mval(prev[g.name], metric) > 0) || mval(wipM[g.name], metric) > 0; })
      .sort(function (a, b) { return mval(b, metric) - mval(a, metric); });

    // Two labelled controls (Dec 2026): a segmented choice of measure, and an on/off switch for secondary
    // muscles. They were four loose pills that read as one choice of four.
    // I-92 (20 Dec), revised (owner, 20 Dec): the secondary switch changes the muscle charts (body map, muscle
    // bars, heatmap, monthly maps) but not the focus table, so it no longer sits at the top of the page, where it
    // read as applying to the focus table too. It sits in the control row of each muscle chart instead: beside
    // Show on the body map and beside Measure on the muscle bars. Both are the one setting.
    var secToggle = function () { return toggleControl('Count secondary muscles', '½ set each', state.secondary, function (v) { state.secondary = v; }); };
    var measureBar = function () { return h('div', { cls: 'ctl-bar tight' }, [load ? segControl('Measure', [['sets', 'Working sets'], ['volume', 'Volume (' + WU + ')']], metric, function (v) { state.balanceMetric = v; }) : null, secToggle()]); };
    var wnB = wipNote(r); if (wnB) els.view.appendChild(wnB);

    // focus bars and the range body map share a row on wide screens (stacked below 1024px)
    var balTop = h('div', { cls: 'bal-top' });
    els.view.appendChild(balTop);
    var fsec = h('section');
    balTop.appendChild(fsec);
    fsec.appendChild(chartTitle('Q3', 'Which ', 'focus', ' did I train, and how much?'));
    fsec.appendChild(legend([{ color: 'var(--good)', label: 'This period' }, { color: 'var(--context)', label: r.hasPrev ? 'Prior ' + fWeeks(r.weeks) + ' (' + r.prevLabel + ')' : 'No earlier period' }]));
    var mix = focusTable(r, widthOf(fsec));
    fsec.appendChild(mix.svg);
    fsec.appendChild(h('p', { cls: 'note', text: (state.focus !== 'all' ? 'This chart counts all workouts, so ' + state.focus + ' can be seen against the rest; the charts below show ' + state.focus + ' workouts only. ' : '') + 'A workout counts once for each group it trained: a day of push and legs adds to both. Neutral sets are neither push nor pull, such as lateral raises.' }));
    var ppNow = pushPull(mix.cur), ppPrev = pushPull(mix.prev);
    // I-90: with all workouts the takeaway gives push : pull and which way it leans, so the note adds only the
    // prior period; under a focus filter the takeaway doesn't, so the note keeps the whole line
    if (ppNow !== null && (state.focus !== 'all' || ppPrev !== null)) fsec.appendChild(h('p', { cls: 'note' }, rich(state.focus === 'all'
      ? (ppPrev !== null ? 'Push : pull was ' + f1(ppPrev) + ' : 1 in the prior ' + fWeeks(r.weeks) + ' (' + f1(ppNow) + ' : 1 now).' : '')
      : 'Push : pull **' + f1(ppNow) + ' : 1**' + (ppPrev !== null ? ' (prior ' + f1(ppPrev) + ' : 1)' : '') + '. Above 1, more pushing sets than pulling.')));

    // body map for the range
    var bsec = h('section');
    balTop.appendChild(bsec);
    var rates = muscleRates(r.start, r.end), prevRates = r.hasPrev ? muscleRates(r.prevStart, r.prevEnd) : null;
    // I-109: with a prior period, the map can show change instead of level
    var chgView = !!prevRates && state.bodyView === 'change';
    var dOf = function (m) { return (rates.perWeek[m] || 0) - (prevRates ? prevRates.perWeek[m] || 0 : 0); };
    var eitherOf = function (m) { return (rates.perWeek[m] || 0) > 0 || (prevRates && (prevRates.perWeek[m] || 0) > 0); };
    bsec.appendChild(chgView ? chartTitle('Q3', 'How did my sets ', 'shift', '?') : chartTitle('Q3', 'Where did my sets ', 'land', '?'));
    bsec.appendChild(h('div', { cls: 'ctl-bar tight' }, [prevRates ? segControl('Show', [['level', 'Sets per week'], ['change', 'Change vs prior']], state.bodyView, function (v) { state.bodyView = v; }) : null, secToggle()]));
    var secWord = state.secondary ? ', secondary at ½' : ', primary only';
    bsec.appendChild(chgView ? changeLegend('Change in working sets per week vs prior ' + fWeeks(r.weeks) + secWord) : heatLegend('Working sets per week' + secWord, WEEK_BINS, 'sets/wk'));
    var bodyRow = h('div', { cls: 'body-row' });
    bsec.appendChild(bodyRow);
    // I-106: a little smaller beside the focus table on wide screens (250, was 300), so the two columns end closer
    // together instead of leaving a gap under the table; stacked on narrower screens it keeps 300
    var bodyW = window.matchMedia('(min-width: 1024px)').matches ? 250 : 300;
    bodyRow.appendChild(bodyPair(rates.perWeek, WEEK_BINS, Math.min(bodyW, widthOf(bsec) - 8), chgView ? 'Body map of the change in working sets per week by muscle, ' + r.label + ' against the prior ' + fWeeks(r.weeks) : 'Body map of working sets per week by muscle, ' + r.label, function (m) {
      var v = rates.perWeek[m] || 0, st = rates.stats[m];
      if (chgView) { var dd = dOf(m); return [m + ' · ' + r.label, (Math.abs(dd) < 0.05 ? 'No change' : (dd > 0 ? '+' : '−') + fSets(Math.abs(dd)) + ' sets/week') + ' vs prior', fSets(v) + ' sets/week now · ' + fSets(prevRates.perWeek[m] || 0) + ' before']; }
      return [m + ' · ' + r.label, fSets(v) + ' sets/week',
        fSets(rates.total[m] || 0) + ' sets in range' + (st && state.secondary && st.secSets ? ' (' + fSets(st.secSets * SEC_CREDIT) + ' as secondary)' : ''),
        prevRates ? 'Previous period ' + fSets(prevRates.perWeek[m] || 0) + '/week' : null];
    }, chgView ? { fillOf: function (m) { return changeColor(dOf(m), eitherOf(m)); } } : null));
    // I-11: click (or Enter on) a muscle to pick it out: the other muscles fade on the map, the bars and the
    // weekly heatmap until it is clicked again or cleared. A hover elsewhere still lights its own marks.
    var pinNote = h('p', { cls: 'note pin-note', 'aria-live': 'polite' });
    bsec.appendChild(pinNote);
    Array.prototype.forEach.call(bodyRow.querySelectorAll('path[data-hl]'), function (p) {
      var m = p.getAttribute('data-hl'), pick = function () { state.musclePin = state.musclePin === m ? null : m; applyPin(); };
      p.setAttribute('role', 'button'); p.style.cursor = 'pointer';
      // a role=img svg hides its children from screen readers, so the map becomes a labelled group of buttons
      for (var sv = p.ownerSVGElement; sv; sv = sv.parentNode && sv.parentNode.closest ? sv.parentNode.closest('svg') : null) if (sv.getAttribute('role') === 'img') sv.setAttribute('role', 'group');
      p.addEventListener('click', pick);
      p.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(); } });
    });
    // name the extremes in words, so the reader doesn't have to decode the shades on small shapes
    var onFig = BODY_MUSCLES.map(function (m) { return { m: m, v: rates.perWeek[m] || 0 }; }).sort(function (a, b) { return b.v - a.v; });
    var trained = onFig.filter(function (o) { return o.v > 0; });
    // I-15 (Balance review, 20 Dec): a little larger, one labelled line each (a wrapped name hangs under its
    // line, never under the label), and the untrained muscles named. The unit is in the key above.
    if (chgView) {
      // the change view's key names the biggest moves each way, so it reads without decoding the shades
      var mv = BODY_MUSCLES.filter(eitherOf).map(function (m) { return { m: m, d: dOf(m) }; });
      var ups = mv.filter(function (o) { return o.d >= CHG_BINS[0]; }).sort(function (a, b) { return b.d - a.d; }).slice(0, 3);
      var dns = mv.filter(function (o) { return o.d <= -CHG_BINS[0]; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 3);
      var same = mv.length - mv.filter(function (o) { return Math.abs(o.d) >= CHG_BINS[0]; }).length;
      var nmc = function (o) { return '**' + o.m + '** ' + (o.d > 0 ? '+' : '−') + fSets(Math.abs(o.d)); };
      var kRowC = function (k, v) { return [h('span', { cls: 'bk-k', text: k }), h('span', null, rich(v))]; };
      bsec.appendChild(h('div', { cls: 'body-key' }, kRowC('Up', ups.length ? ups.map(nmc).join(', ') : 'none by 1+ a week').concat(
        kRowC('Down', dns.length ? dns.map(nmc).join(', ') : 'none by 1+ a week'),
        same ? kRowC('Same', same + ' muscle' + (same === 1 ? '' : 's') + ' within 1 set a week') : [])));
    } else if (trained.length >= 4) {
      var nm = function (o) { return '**' + o.m + '** ' + fSets(o.v); };
      // no sets: dropped muscles vs ones never trained since logging began (I-89, the same split as the takeaway)
      var ngB = muscleNeglect(r), untrained = onFig.filter(function (o) { return !o.v; }).map(function (o) { return o.m; });
      var nvB = untrained.filter(function (m) { return ngB.never.indexOf(m) >= 0; }), drB = untrained.filter(function (m) { return nvB.indexOf(m) < 0; });
      var lst = function (a) { return a.length <= 3 ? a.join(', ') : a.length + ' muscles'; };
      var kRow = function (k, v) { return [h('span', { cls: 'bk-k', text: k }), h('span', null, rich(v))]; };
      bsec.appendChild(h('div', { cls: 'body-key' }, kRow('Most', trained.slice(0, 3).map(nm).join(', ')).concat(
        kRow('Least', trained.slice(-2).reverse().map(nm).join(', ')),
        drB.length ? kRow('None', lst(drB) + ' (outlined)') : [],
        nvB.length ? kRow('Never', lst(nvB) + ' (outlined), never trained') : [])));
    }
    var off = offFigure(rates.total);
    if (off) bsec.appendChild(h('p', { cls: 'note', text: off }));

    // the bars are totals for the range, unlike the per-week body map and heatmap, so the key says so first (I-84)
    var lg = [(metric === 'sets' ? 'Total working sets' : 'Total volume (' + WU + ')') + (r.weeks ? ', ' + fWeeks(r.weeks) : ', whole range'),
      { color: 'var(--good)', label: state.secondary ? 'Primary' : 'This period' }];
    if (state.secondary) lg.push({ color: 'var(--secondary)', label: 'Secondary (½ credit)' });
    lg.push({ color: 'var(--context)', label: prev ? 'Prior ' + fWeeks(r.weeks) + ' (' + r.prevLabel + ')' : 'No earlier period' });
    // I-07: working sets use the body map's fixed steps, so the same teal means the same amount in both. Volume
    // has no fixed steps, so it is still shaded by thirds of the range, and the legend says so.
    var hmLegend = metric === 'sets'
      ? ['Working sets per week, same steps as the body map', { shape: 'sq', color: 'var(--ramp-1)', label: 'Under ' + WEEK_BINS[0] }, { shape: 'sq', color: 'var(--ramp-2)', label: WEEK_BINS[0] + ' to under ' + WEEK_BINS[1] }, { shape: 'sq', color: 'var(--ramp-3)', label: WEEK_BINS[1] + '+' }, { shape: 'sq', outline: true, label: 'None' }]
      : ['Volume per week, shaded by thirds of this range', { shape: 'ramp' }, { shape: 'sq', outline: true, label: 'None' }];
    var groups = arr.map(function (g) { return g.name; });
    var lsec = h('section');
    els.view.appendChild(lsec);
    if (widthOf(lsec) >= 760) {
      // one row per muscle: its bars and its weeks side by side, so a group's total and its gaps read together
      lsec.appendChild(chartTitle('Q3', 'Is my training ', 'balanced', '? By muscle group, and when was one neglected?'));
      lsec.appendChild(measureBar());
      // long ranges: narrow the bars (down to 360px) before the heatmap has to scroll (cells need 10px a week)
      var LW = widthOf(lsec), hmGap = 24, top = 14, ROW = 34, nWk = Math.floor((weekStart(r.viewEnd) - weekStart(r.start)) / 7) + 1;
      var barsW = Math.max(360, Math.min(Math.round(LW * 0.46), LW - hmGap - nWk * 10 - (r.live ? 8 : 0)));  // 8: the Now column's spacing
      // each key sits over its own chart (I-88): the bars' key over the bars, the heatmap's over the weeks
      lsec.appendChild(h('div', { cls: 'ladder-legends', style: 'grid-template-columns:' + (barsW + hmGap) + 'px minmax(0, 1fr)' }, [legend(lg), legend(hmLegend)]));
      var bars = muscleBars(arr, prev, metric, barsW, false);
      bars.setAttribute('x', 0); bars.setAttribute('y', top - 2);
      var heat = muscleHeatmap(r, groups, metric, LW - barsW - hmGap, { labelW: 0, rowH: ROW, top: top });
      heat.setAttribute('x', barsW + hmGap); heat.setAttribute('y', 0);
      // the bars stay put and only the heatmap scrolls, so opening on the latest week never hides a group's name
      // or total; each half draws its own share of the alternate-row bands
      var heatW = Number(heat.getAttribute('width')), hH = Math.max(Number(bars.getAttribute('height')) + top, Number(heat.getAttribute('height')));
      var left = svgBox(barsW + hmGap, hH, 'Muscle groups: ' + (metric === 'sets' ? 'working sets' : 'volume') + ' in the range');
      var right = svgBox(heatW, hH, 'Week-by-week heatmap of the same muscle groups');
      // the banding stops short of the week-in-progress column (owner, 19 Dec), so its own band reads as one strip
      var bandW = heat.hasAttribute('data-wip-x') ? Number(heat.getAttribute('data-wip-x')) - 2 : heatW;
      groups.forEach(function (g, i) { if (i % 2) [[left, barsW + hmGap], [right, bandW]].forEach(function (p) { p[0].appendChild(s('rect', { x: 0, y: top + i * ROW - 3, width: p[1], height: ROW, fill: 'var(--bg-band)' })); }); });
      heat.setAttribute('x', 0);
      left.appendChild(bars); right.appendChild(heat);
      lsec.appendChild(h('div', { cls: 'pin-row' }, [left, h('div', { cls: 'scroll-x latest' }, right)]));
    } else {
      // narrow screens: the bars, then the heatmap with its own labels, in the same order
      lsec.appendChild(chartTitle('Q3', 'Is my training ', 'balanced', '? By muscle group'));
      lsec.appendChild(measureBar());
      lsec.appendChild(legend(lg));
      lsec.appendChild(muscleBars(arr, prev, metric, widthOf(lsec), false));
      lsec.appendChild(chartTitle('Q3', 'When was a group ', 'neglected', '?'));
      lsec.appendChild(legend(hmLegend));
      // the muscle names stay pinned on the left while the weeks scroll
      var HLW = 92, hmap = muscleHeatmap(r, groups, metric, widthOf(lsec) - HLW, { labelW: 0 });  // first: it sets HEAT_CELL
      lsec.appendChild(h('div', { cls: 'pin-row' }, [heatLabels(groups, HLW), h('div', { cls: 'scroll-x latest' }, hmap)]));
    }

    // monthly small multiples: every month since the data starts, same fixed scale
    // Folded away by default: the heatmap above already shows week-by-week gaps for the range. Opened, it is
    // the long view (every month since Aug 2025) and a shortcut to set the range to a month.
    var nMonths = (function () { var a = new Date(M.dataStart * 864e5), b = new Date(M.today * 864e5); return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1; })();
    var msec = h('details', { cls: 'more-sec', open: !!state.monthsOpen });
    els.view.appendChild(msec);
    msec.appendChild(h('summary', null, [h('span', { cls: 'ctitle' }, ['How has my ', h('b', { text: 'focus' }), ' shifted? Month by month']), h('span', { cls: 'more-hint', text: nMonths + ' body maps · ' + (state.monthsOpen ? 'hide' : 'show') })]));
    var mbody = h('div');
    msec.appendChild(mbody);
    var fillMonths = function () {
      if (mbody.firstChild) return;
      mbody.appendChild(heatLegend('Working sets per week, same scale as above', WEEK_BINS, null));
      mbody.appendChild(h('p', { cls: 'note', text: 'Every month since ' + fMonthYear(M.dataStart) + '. Months in the selected range are highlighted. The number is workouts that month (* = month so far). Select a month to set the range to it.' }));
      mbody.appendChild(monthMultiples(r, widthOf(msec)));
      if (musc) applyPin();  // opened after a pick: its maps take the pick too (code review, 21 Dec)
    };
    if (state.monthsOpen) fillMonths();
    msec.addEventListener('toggle', function () {
      state.monthsOpen = msec.open;
      msec.querySelector('.more-hint').textContent = nMonths + ' body maps · ' + (msec.open ? 'hide' : 'show');
      if (msec.open) fillMonths();
    });

    // I-11: the picked muscle, applied to every muscle mark on the tab (the focus table's rows are left alone)
    var musc = {}; BODY_MUSCLES.concat(arr.map(function (g) { return g.name; })).forEach(function (n) { musc[n] = true; });
    function applyPin() {
      var pin = state.musclePin, row = pin && arr.some(function (g) { return g.name === pin && (mval(g, metric) > 0 || (prev && mval(prev[g.name], metric) > 0)); });
      Array.prototype.forEach.call(els.view.querySelectorAll('[data-hl]'), function (el) {
        var n = el.getAttribute('data-hl'); if (!musc[n]) return;
        el.classList.toggle('pin', !!pin && n === pin); el.classList.toggle('pin-dim', !!pin && n !== pin);
        if (el.getAttribute('role') === 'button') el.setAttribute('aria-pressed', String(!!pin && n === pin));
      });
      pinNote.textContent = '';
      append(pinNote, pin ? [h('b', { text: pin }), row ? ' picked out on the map, the bars and the weekly heatmap. ' : ' picked out: no working sets for it in this range. ',
        h('button', { type: 'button', cls: 'linkish', text: 'Clear', onclick: function () { state.musclePin = null; applyPin(); } })]
        : ['Select a muscle to pick it out in the bars and the weekly heatmap.']);
    }
    applyPin();

    // The takeaway answers "balanced?" (I-85, Balance review): a focus gone quiet first (as on the Overview),
    // then the push / pull / legs split in the Overview's own words, the push : pull ratio, and the muscle group
    // that went the most weeks without a set. Under a focus filter the split means nothing, so it names the
    // most and fewest trained muscles instead.
    var nonzero = arr.filter(function (g) { return mval(g, metric) > 0 && NOT_A_MUSCLE.indexOf(g.name) < 0; });  // muscles only
    if (!nonzero.length) return r.phrase + ': there are no working sets.';
    var out = [], gap = gapLine(r), spl = splitLine(r), ppR = pushPull(mix.cur), ng = muscleNeglect(r);
    var lc = function (str) { return str.charAt(0) === '*' ? str : str.charAt(0).toLowerCase() + str.slice(1); };
    if (spl) out.push(r.phrase + ': ' + lc(spl).replace(' in this range', ''));  // the phrase already names the range
    else {
      var hi = nonzero[0], lo = nonzero[nonzero.length - 1];
      var fmt = function (g) { return metric === 'sets' ? fSets(mval(g, metric)) + ' sets' : f0(mval(g, metric)) + ' ' + WU; };
      out.push(r.phrase + ': **' + hi.name + '** got the most ' + (metric === 'sets' ? 'working sets' : 'volume') + ' (' + fmt(hi) + ') and **' + lo.name + '** the fewest (' + fmt(lo) + ')' +
        (state.secondary && metric === 'sets' ? ', secondary muscles at ½' : '') + '.');
    }
    // which way it leans, so "a balanced split" beside 0.7 : 1 doesn't read as a contradiction
    if (spl && ppR !== null) out.push('Push : pull **' + f1(ppR) + ' : 1**' + (ppR >= 1.1 ? ', more pushing than pulling' : ppR <= 0.9 ? ', more pulling than pushing' : ', about even') + '.');
    // dropped muscles first (real neglect), then the patchiest trained one; never-trained muscles are left out (I-89)
    var dr = ng.dropped.slice(0, 3).map(function (o) {
      return '**' + o.name + '** (' + (o.prev ? o.prev + ' in the prior ' + fWeeks(r.weeks) : 'last trained ' + fDate(o.last)) + ')';
    });
    if (dr.length) out.push('No sets this period for ' + (dr.length > 1 ? dr.slice(0, -1).join(', ') + ' and ' + dr[dr.length - 1] : dr[0]) +
      (ng.dropped.length > 3 ? ' and ' + (ng.dropped.length - 3) + ' more' : '') + '.');
    var pt = ng.patchy;
    if (pt && pt.empty >= 2) out.push((dr.length ? 'Of the rest, ' : '') + '**' + pt.name + '** went the most weeks without a set: **' + pt.empty + ' of ' + ng.weeks + '**.');
    else if (pt && !pt.empty && !dr.length) out.push('Every muscle group you trained got sets every week.');
    return (gap ? '!! ' + gap + '.\n' : '') + out.join(' ');  // the gap alert as on the Overview
  }

  // opts (for the combined ladder): labelW 0 hides the labels; rowH and top line rows up with muscleBars.
  // muscle names for a heatmap drawn with labelW 0, pinned beside it (rows as in muscleHeatmap's default layout)
  // HEAT_ROW and HEAT_CELLH are the last default-layout heatmap's row pitch and cell height (muscleHeatmap sets them)
  var HEAT_CELL = 18, HEAT_ROW = 20, HEAT_CELLH = 18;
  function heatLabels(groups, labelW) {
    var top = 14, rowH = HEAT_ROW, svg = svgBox(labelW, top + groups.length * rowH, '');
    svg.setAttribute('aria-hidden', 'true');
    groups.forEach(function (g, i) { svg.appendChild(s('text', { 'data-hl': g, x: labelW - 6, y: top + i * rowH + HEAT_CELLH / 2, 'dominant-baseline': 'central', 'text-anchor': 'end', text: g, style: 'fill:var(--text)' })); });
    return svg;
  }
  var HEAT_MIN_ROW = 17;  // fits a 12px muscle name with a little air
  function muscleHeatmap(r, groups, metric, w, opts) {
    opts = opts || {};
    // the week in progress is one more column, on the band (owner, 19 Dec), as on the Consistency calendar
    var w0 = weekStart(r.start), nW = Math.floor((weekStart(r.viewEnd) - w0) / 7) + 1;
    var cells = {};
    var add = function (m, d, v) { var k = m + '|' + weekStart(d); cells[k] = (cells[k] || 0) + v; };
    M.sets.forEach(function (st) {
      if (!inR(st.d, r.start, r.viewEnd) || !st.working || !(st.reps > 0) || !fw(M.wById[st.wid])) return;
      var v = metric === 'sets' ? 1 : (st.vol || 0);
      add(st.muscle, st.d, v);
      if (state.secondary) st.secondary.forEach(function (m) { add(m, st.d, v * SEC_CREDIT); });
    });
    var bins = metric === 'sets' ? WEEK_BINS : terciles(Object.keys(cells).filter(function (k) { return !isWip(r, Number(k.split('|')[1])); }).map(function (k) { return cells[k]; }));
    var shade = function (v) { return metric === 'sets' ? heatColor(v, bins) : rampColor(v, bins); };
    var labelW = opts.labelW !== undefined ? opts.labelW : 92, top = opts.top || 14;
    var cell = Math.max(8, Math.min(opts.rowH ? 30 : 18, Math.floor((w - labelW - (r.live ? 8 : 0)) / nW) - 2)), gap = 2;  // 8: the Now column's spacing (WG * 2, below)
    HEAT_CELL = cell;  // heatLabels() lines its names up with these rows
    // rows never get shorter than HEAT_MIN_ROW (owner, 19 Dec): on a phone, long ranges shrink cells to 8px and the
    // muscle names beside them overlapped; the cells grow taller instead, as on the calendar
    var rowH = opts.rowH || Math.max(cell + gap, HEAT_MIN_ROW), cellH = opts.rowH ? opts.rowH - 10 : rowH - gap;
    HEAT_ROW = rowH; HEAT_CELLH = cellH;
    // the week-in-progress column stands a little apart (owner, 19 Dec), so its band shows on both sides of the
    // cells, as on the calendar; packed 2px apart, the band was all but hidden
    var WG = r.live ? 4 : 0, colX = function (col) { return labelW + col * (cell + gap) + (r.live && col === nW - 1 ? WG : 0); };
    var W = labelW + nW * (cell + gap) + WG * 2, H = top + groups.length * rowH + (r.live ? WIP_LABEL_H : 0);
    var svg = svgBox(W, H, 'Muscle group by week heatmap');
    if (r.live) {
      var bx = colX(nW - 1) - WG;
      wipRect(svg, bx, top - 4, cell + WG * 2, H - top + 4);
      svg.setAttribute('data-wip-x', bx);  // where the row banding stops (viewBalance)
      wipColLabel(svg, colX(nW - 1) + cell / 2, H - 2, W);
    }
    var lastM = -1, lastLbl = null;
    for (var wk = 0; wk < nW; wk++) {
      var m = new Date((w0 + wk * 7 + 3) * 864e5).getUTCMonth();
      if (m !== lastM) {
        // as on the calendar: a part-month first column put "Sep" on top of "Oct" on phones, so keep the later one
        if (lastLbl && colX(wk) - lastLbl.x < 26) svg.removeChild(lastLbl.el);
        lastLbl = { x: colX(wk), el: svg.appendChild(s('text', { x: colX(wk), y: 9, text: MON[m] })) };
        lastM = m;
      }
    }
    var root = svg;
    groups.forEach(function (g, i) {
      var svg = root.appendChild(s('g', { 'data-hl': g }));
      var y0 = top + i * rowH;
      if (labelW) svg.appendChild(s('text', { x: labelW - 6, y: y0 + cellH / 2, 'dominant-baseline': 'central', 'text-anchor': 'end', text: g, style: 'fill:var(--text)' }));
      for (var k = 0; k < nW; k++) {
        (function (ws2, col) {
          var v = cells[g + '|' + ws2] || 0, x0 = colX(col);
          var rc = v ? s('rect', { x: x0, y: y0, width: cell, height: cellH, rx: 2, fill: shade(v) })
            : s('rect', { x: x0 + 0.5, y: y0 + 0.5, width: cell - 1, height: cellH - 1, rx: 2, fill: 'none', stroke: 'var(--rule)' });
          svg.appendChild(rc);
          if (v) interact(rc, function () { return ['Week of ' + fDate(ws2) + (isWip(r, ws2) ? ' (in progress)' : '') + ' · ' + g, metric === 'sets' ? fSets(v) + ' working sets' : f0(v) + ' ' + WU, state.secondary ? 'Includes secondary muscles at ½ credit' : null, isWip(r, ws2) ? WIP_TIP : null]; }, null, g + ' week of ' + fDate(ws2));
        })(w0 + k * 7, k);
      }
    });
    return root;
  }

  function monthMultiples(r, w) {
    var wrap = h('div', { cls: 'months' });
    var first = new Date(M.dataStart * 864e5), last = new Date(M.today * 864e5);
    var y = first.getUTCFullYear(), m = first.getUTCMonth();
    var cardW = w < 600 ? Math.floor((w - 16) / 3) : 104;
    while (y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth())) {
      (function (yy, mm) {
        var a = Math.round(Date.UTC(yy, mm, 1) / 864e5), b = Math.round(Date.UTC(yy, mm + 1, 1) / 864e5) - 1;
        var rt = muscleRates(a, b), name = MON[mm] + ' ' + String(yy).slice(2);
        // the month's whole weeks: those whose Thursday falls in the month (as the weekly bars label them)
        var wkA = a + (3 - wdow(a) + 7) % 7 - 3, wkB = b - (wdow(b) - 3 + 7) % 7 + 3;
        var inSel = wkA <= r.end && wkB >= r.start, partial = b > M.today;
        var nW = workoutsIn(a, b).length;
        var card = h('button', { cls: 'month' + (inSel ? ' sel' : ''), style: 'width:' + cardW + 'px', 'aria-label': MON[mm] + ' ' + yy + ', ' + nW + ' workouts. Set the range to this month’s weeks.',
          onclick: function () { state.preset = 'custom'; state.customFrom = wkA; state.customTo = wkB; render(); window.scrollTo({ top: 0, behavior: smoothOrNot() }); } });
        card.appendChild(h('div', { cls: 'm-lbl' }, [h('b', { text: name }), h('span', { text: nW + (partial ? '*' : '') })]));
        card.appendChild(bodyPair(rt.perWeek, WEEK_BINS, cardW - 8, 'Body map for ' + MON[mm] + ' ' + yy, function (mu) {
          var v = rt.perWeek[mu] || 0;
          return [MON[mm] + ' ' + yy + (partial ? ' (so far)' : '') + ' · ' + mu, fSets(v) + ' sets/week', fSets(rt.total[mu] || 0) + ' sets in the month · ' + nW + ' workouts'];
        }, { labels: false }));
        Array.prototype.forEach.call(card.querySelectorAll('[tabindex]'), function (n) { n.removeAttribute('tabindex'); });
        wrap.appendChild(card);
      })(y, m);
      m++; if (m > 11) { m = 0; y++; }
    }
    return wrap;
  }

  // ======================================================================== EFFORT (Q4)
  // the Effort charts reach on into the week in progress (owner, 18 Dec), on its faint band, like the other charts
  function effortX(r, w, pad) { return lin(r.start - 0.5, r.viewEnd + 0.5, pad.l, w - pad.r); }
  // 0..top in 2 to 4 nice steps (1, 2, 2.5, 5 × 10^k), choosing the smallest top that is at least v
  function tightTicks(v) {
    var best = null;
    for (var e = Math.floor(Math.log(v) / Math.LN10) - 2; e <= Math.floor(Math.log(v) / Math.LN10) + 1; e++) {
      [1, 2, 2.5, 5].forEach(function (m) {
        var st = m * Math.pow(10, e), n = Math.ceil(v / st - 1e-9);
        if (n >= 2 && n <= 4 && (!best || n * st < best.top || (n * st === best.top && n > best.n))) best = { st: st, n: n, top: n * st };
      });
    }
    var out = []; for (var k = 0; k <= best.n; k++) out.push(+(k * best.st).toFixed(6));
    return out;
  }
  function fVolK(v) { return v === 0 ? '0' : fKg(v / 1000) + 'k'; }
  // Average volume per workout of one focus in a period (null when that focus has no workouts there).
  // Workouts with no load (volume 0) are left out, as in the rolling average.
  // Legend entry for the hollow no-load ring, only when the range has one.
  // Whether any workout in the range carried load. Bodyweight-only or cardio-only training has none, so the
  // volume charts give way to working sets, with a note saying why (SetScape, 18 Dec 2026).
  function hasLoad(r) { return workoutsIn(r.start, r.end).some(function (q) { return !q.noLoad; }); }
  var NO_LOAD_NOTE = 'No sets with added weight in this range, so there is no volume (weight × reps) to chart. Working sets per week instead.';
  function noLoadKey(r) {
    return workoutsIn(r.start, r.end).some(function (q) { return q.noLoad; }) ? { shape: 'ring', color: 'var(--text-muted)', label: 'No load', tip: 'noload' } : null;
  }
  // The last workout of focus f up to the end of the range (any date, ignoring the focus filter), when it is
  // FOCUS_GAP_DAYS or more before the range ends; otherwise null. Only GAP_FOCI are called out (never "Other").
  function focusGap(f, r) {
    if (GAP_FOCI.indexOf(f) < 0) return null;
    // a workout in the week in progress clears the gap: the week stays out of the totals, but the focus
    // has been trained, so "none since" would be false (r.viewEnd is r.end unless the range is live)
    var last = null;
    M.workouts.forEach(function (q) { if (hasFocus(q, f) && q.d <= r.viewEnd) last = q; });
    if (!last || last.d > r.end || r.end - last.d < FOCUS_GAP_DAYS) return null;
    return { last: last, weeks: Math.floor((r.end - last.d) / 7) };
  }
  function focusAvgVolume(list, f) {
    var q = list.filter(function (w) { return hasFocus(w, f) && !w.fx[f].noLoad; });
    return q.length ? q.reduce(function (a, w) { return a + w.fx[f].vol; }, 0) / q.length : null;
  }
  // Volume per workout, one row per focus. Each workout is a faint dot; the line is the rolling average of
  // the last ROLL workouts of that focus. Each row has its own zero-based scale (owner, 18 Dec, I-47): a shared
  // one let a big Legs day flatten Push and Pull. Rows compare with themselves over time, not by height; the top
  // of each scale is always labelled, so the numbers say how they differ.
  // opts.rowH: a taller row, so the Overview card can fill the height of the Balance card beside it
  function focusVolumeRows(r, w, compact, opts) {
    var ws = workoutsIn(r.start, r.end);
    var prevWs = r.hasPrev ? workoutsIn(r.prevStart, r.prevEnd) : null;
    // a group with no load in the range (cardio, usually) has nothing to plot. A group trained only in the week
    // in progress still gets its row (owner, 19 Dec): its dot sits on the band, and the row says it has none in range.
    var wip = wipWorkouts(r);
    var loadedIn = function (list, f) { return list.some(function (q) { return hasFocus(q, f) && !q.fx[f].noLoad; }); };
    var foci = FOCI.filter(function (f) { return loadedIn(ws, f) || loadedIn(wip, f); });
    var pad = { l: 34, r: compact ? 66 : 70, t: 30, b: 6 };  // room for "now 3.7k" past the line's end
    var rowH = opts && opts.rowH ? opts.rowH : compact ? 96 : 112, axisH = 20, H = foci.length * rowH + axisH;
    var svg = svgBox(w, Math.max(H, 40), 'Volume per workout, one row per workout focus, with a ' + ROLL + '-workout rolling average');
    if (!foci.length) return svg;
    var x = effortX(r, w, pad), root = svg;
    foci.forEach(function (f, i) {
      var svg = root.appendChild(s('g', { 'data-hl': f }));  // I-105: a takeaway name lights up its row
      var rows = ws.filter(function (q) { return hasFocus(q, f); });
      var wipRows = wip.filter(function (q) { return hasFocus(q, f); }), onlyWip = !rows.length;
      // this row's scale (owner, 18 Dec): the tightest nice scale of 2 to 4 steps whose top clears the highest
      // point, so the top isn't far above the data (a 2k step could put it near double the trend)
      // (a row with only this week's workouts is scaled to them, as there is nothing else to fit)
      // I-105: the full chart draws the prior period's average per workout as a dotted line, so the header's
      // "+38% vs prior" can be seen as the gap between it and the trend; the scale makes room for it
      var pLine = !compact && !onlyWip && prevWs && f !== 'Other' ? focusAvgVolume(prevWs, f) : null;
      var maxV = Math.max.apply(null, (onlyWip ? wipRows : rows).map(function (q) { return Math.max(q.fx[f].vol, onlyWip ? 0 : q.fx[f].roll || 0); }).concat([100, pLine || 0]));
      var ticks = tightTicks(maxV * 1.04), top = ticks[ticks.length - 1];
      var y0 = i * rowH, base = y0 + rowH - pad.b, y = lin(0, top, base, y0 + pad.t);
      // rows are separated by a hairline above each one after the first (owner, 18 Dec: the grey banding
      // muddied this week's band); the bold row header starts each chart
      if (i) svg.appendChild(s('line', { x1: 0, x2: w, y1: y0 + 0.5, y2: y0 + 0.5, stroke: 'var(--rule)' }));
      wipBand(svg, x, r, y0 + pad.t - 6, base);
      // row header: name and count on the left; average per workout and its change on the right.
      // On narrow widths the wording shortens so the two sides never overlap (~6.5px per 12px character).
      var avg = focusAvgVolume(ws, f), pAvg = prevWs ? focusAvgVolume(prevWs, f) : null;
      var d = f !== 'Other' && pAvg && avg !== null ? (avg - pAvg) / pAvg * 100 : null;
      // a plain signed change, coloured (owner, 18 Dec: fewer arrows; matches the Balance card)
      var dTxt = d === null ? '' : '  ' + (Math.round(d) === 0 ? '±' : d > 0 ? '+' : '−') + f0(Math.abs(d)) + '% vs prior';
      var dCol = d === null || Math.abs(d) < EFFORT_FLAT_PCT ? 'text-muted' : d >= 0 ? 'good-text' : 'bad-text';  // a change of a percent or so is noise, not good or bad
      var cnt = onlyWip ? ' · none in range' : ' · ' + rows.length + ' workout' + (rows.length === 1 ? '' : 's'), avgTxt = 'avg ' + (avg === null ? '—' : fVolK(avg)) + ' per workout';
      if (onlyWip) { avgTxt = wipRows.length + ' this week, counted once it ends'; dTxt = ''; }
      // a focus with no workout in the last FOCUS_GAP_DAYS of the range says when it was last trained
      var gap = focusGap(f, r), gapTxt = gap ? ' · none since ' + fDate(gap.last.d, false) : '';
      var fits = function () { return (f.length + cnt.length + gapTxt.length + avgTxt.length + dTxt.length) * 6.5 + 16 < w; };
      if (!fits()) avgTxt = onlyWip ? wipRows.length + ' this week' : 'avg ' + (avg === null ? '—' : fVolK(avg));
      if (!fits() && dTxt) dTxt = dTxt.replace(' vs prior', '');
      if (!fits()) cnt = onlyWip ? ' · none' : ' · ' + rows.length;
      if (!fits() && gap) gapTxt = ' · since ' + fDate(gap.last.d, false);
      var left = [s('tspan', { text: f, style: 'fill:var(--text);font-weight:700' }), s('tspan', { text: cnt })];
      if (gapTxt) left.push(s('tspan', { text: gapTxt, style: 'font-weight:700;fill:var(--bad-text)' }));
      svg.appendChild(s('text', { x: 0, y: y0 + 15, cls: 'rowhead' }, left));
      var right = [s('tspan', { text: avgTxt })];
      if (dTxt) right.push(s('tspan', { text: dTxt, style: 'font-weight:700;fill:var(--' + dCol + ')' }));
      svg.appendChild(s('text', { x: w, y: y0 + 15, 'text-anchor': 'end', cls: 'rowhead' }, right));
      // every tick labelled (the middle ones drop out only when they would crowd, on short rows); one faint guide at the top
      var gapPx = (base - y(top)) / (ticks.length - 1);
      ticks.forEach(function (v, k) {
        if (v && k < ticks.length - 1 && gapPx < 16 && k % 2) return;
        if (v === top) svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v), stroke: 'var(--rule)', 'stroke-dasharray': '2 3' }));  // only the top guide (owner)
        svg.appendChild(s('text', { x: pad.l - 6, y: v ? y(v) + 3 : base - 1, 'text-anchor': 'end', text: fVolK(v) }));  // 0 sits just above the baseline
      });
      svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: base, y2: base, stroke: 'var(--rule)' }));
      if (pLine) {
        svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: y(pLine), y2: y(pLine), stroke: 'var(--text-muted)', 'stroke-width': 1.5, 'stroke-dasharray': '2 3', 'stroke-linecap': 'round' }));
      }
      // a workout with no load is a hollow ring resting on the axis (release QA: it sat half under the line): logged, but not part of the average
      // many workouts on a narrow row (Morgan, 52 weeks on a phone) merged into a band: dense rows get smaller, lighter dots (release QA, 21 Dec)
      var dn2 = rows.length / Math.max(1, w - pad.l - pad.r) > 0.35, rD = dn2 ? 1.75 : compact ? 2.5 : 3.5;
      rows.forEach(function (q) {
        svg.appendChild(s('circle', q.fx[f].noLoad ? { cx: x(q.d), cy: y(0) - rD - 1, r: rD, fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.25 } :
          { cx: x(q.d), cy: y(q.fx[f].vol), r: rD, fill: 'var(--text-muted)', opacity: dn2 ? 0.55 : 0.8 }));
      });
      wip.forEach(function (q) {
        if (!hasFocus(q, f)) return;
        var fx = q.fx[f], cy = fx.noLoad ? y(0) - (compact ? 2.5 : 3.5) - 1 : y(Math.min(fx.vol, top)), hit;  // a no-load ring rests on the axis, not across it
        svg.appendChild(s('circle', fx.noLoad ? { cx: x(q.d), cy: cy, r: compact ? 2.5 : 3.5, fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.25 } :
          { cx: x(q.d), cy: cy, r: compact ? 2.5 : 3.5, fill: 'var(--text-muted)', opacity: 0.8 }));
        hit = s('circle', { cls: 'hit', cx: x(q.d), cy: cy, r: 8 });
        interact(hit, function () { return [fDateLong(q.d) + ' · ' + q.title, fx.noLoad ? 'No load logged' : f0(fx.vol) + ' ' + WU + (q.groups.length > 1 ? ' of ' + f : ''), WIP_TIP]; }, function () { openDetail(q.id); }, q.title + ' ' + fDate(q.d));
        svg.appendChild(hit);
      });
      var loaded = rows.filter(function (q) { return !q.fx[f].noLoad; });
      if (f !== 'Other' && loaded.length > 1) {
        var line = loaded.map(function (q) { return [x(q.d), y(q.fx[f].roll)]; });
        svg.appendChild(s('path', { d: pathOf(line), fill: 'none', stroke: 'var(--good)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
        var last = loaded[loaded.length - 1];
        // this week (owner, 18 Dec): the band already marks it, so its workouts are ordinary dots; the average
        // carries on as a dotted line from the last point. Neither counts in the numbers above.
        var wl = wip.filter(function (q) { return hasFocus(q, f) && !q.fx[f].noLoad && q.fx[f].roll !== null; });
        if (wl.length) svg.appendChild(s('path', { d: pathOf([[x(last.d), y(last.fx[f].roll)]].concat(wl.map(function (q) { return [x(q.d), y(Math.min(q.fx[f].roll, top))]; }))), fill: 'none', stroke: 'var(--good)', 'stroke-width': 2, 'stroke-dasharray': '2 3', 'stroke-linecap': 'round' }));
        // "now": the latest rolling average, as against the period's "avg" in the header
        // past this week's band when the range runs up to now, so its hollow dots never sit on the label
        var nowT = s('text', { x: r.live ? x(r.viewEnd + 0.5) + 4 : x(last.d) + 6, y: y(last.fx[f].roll) + 3, style: 'fill:var(--text);font-weight:700' });
        nowT.appendChild(s('tspan', { text: 'now ', style: 'font-weight:400;fill:var(--text-muted)' }));
        nowT.appendChild(s('tspan', { text: fVolK(last.fx[f].roll) }));
        svg.appendChild(nowT);
      }
      // its label goes in the right margin beside "now", as the weekly load chart labels its prior average (in the
      // plot it sat among the dots on dense rows); nudged clear of "now" when the two are close
      if (pLine) {
        var py = y(pLine) + 4, lx = w - pad.r + 6;
        if (f !== 'Other' && loaded.length > 1) {
          var ny = y(loaded[loaded.length - 1].fx[f].roll) + 3;
          lx = r.live ? x(r.viewEnd + 0.5) + 4 : x(loaded[loaded.length - 1].d) + 6;
          if (Math.abs(py - ny) < 13) py = py >= ny ? ny + 13 : ny - 13;
        }
        py = Math.max(y0 + pad.t + 4, Math.min(base + 2, py));
        svg.appendChild(s('text', { x: lx, y: py, text: 'prior ' + fVolK(pLine), style: 'font-size:11px' }));
      }
      rows.forEach(function (q) {
        var fx = q.fx[f], part = q.groups.length > 1 && f !== 'Other';
        var hit = s('circle', { cls: 'hit', cx: x(q.d), cy: fx.noLoad ? y(0) - rD - 1 : y(fx.vol), r: 8 });  // centred on its mark, ring or dot (code review)
        interact(hit, function () {
          if (fx.noLoad) return [fDateLong(q.d) + ' · ' + q.title, 'No load logged (0 ' + WU + ')' + (part ? ' for ' + f : ''), 'Left out of the average and the comparisons'];
          var ctx = f === 'Other' ? 'Focus: Other (not compared)' : fx.change === null ? 'First ' + f + ' workout' :
            (fx.change >= 0 ? '+' : '−') + f0(Math.abs(fx.change)) + ' ' + WU + ' vs previous ' + f + ' workout (' + fDate(fx.prev.d) + ')';
          return [fDateLong(q.d) + ' · ' + q.title, f0(fx.vol) + ' ' + WU + (part ? ' of ' + f + ' (' + q.label + ' workout, ' + f0(q.volume) + ' ' + WU + ' in all)' : ''), ctx, f === 'Other' ? null : ROLL + '-workout avg ' + f0(fx.roll) + ' ' + WU];
        }, function () { openDetail(q.id); }, q.title + ' ' + fDate(q.d) + ', ' + f + ' ' + f0(fx.vol) + ' ' + WU);
        svg.appendChild(hit);
      });
    });
    xAxis(root, x, r.start, r.viewEnd, foci.length * rowH, w);
    return root;
  }
  // Working sets and volume per complete week, as two panels on the same x-axis as the rows above.
  // A dashed line marks this period's weekly average; a faint one the prior period's.
  // metric: 'sets' or 'vol'; defaults to the Measure pills (state.loadMetric)
  // I-123: a week's value with its unit, for the weekly chart's tooltips; each measure's tooltip names its pair too
  var LOAD_PAIR = { sets: 'vol', vol: 'sets', cmin: 'cdist', cdist: 'cmin' };
  // cardio activities, by exercise name; anything else is "Other cardio"
  var CARDIO_KINDS = [['Run', /\b(run|running|jog|jogging|treadmill|sprints?)\b/i, 'Running', 'running'], ['Ride', /cycl|bike|biking|spin|\bride\b/i, 'Cycling', 'cycling'],
    ['Row', /\brow(ing)?\b|rower|\berg\b|ski ?erg/i, 'Rowing', 'rowing'], ['Walk', /walk|hike|hiking|ruck/i, 'Walking', 'walking'], ['Swim', /swim/i, 'Swimming', 'swimming']];
  function cardioKind(name) { for (var i = 0; i < CARDIO_KINDS.length; i++) if (CARDIO_KINDS[i][1].test(name || '')) return CARDIO_KINDS[i][0]; return 'Other'; }
  function cardioName(k, lower) { var c = CARDIO_KINDS.filter(function (o) { return o[0] === k; })[0]; return c ? c[lower ? 3 : 2] : (lower ? 'other cardio' : 'Other cardio'); }
  // a workout list's cardio by activity: { Run: { cmin, cdist }, ... }
  function cardioBy(list) {
    var o = {};
    list.forEach(function (q) { Object.keys(q.cKind || {}).forEach(function (k) { var a = o[k] || (o[k] = { cmin: 0, cdist: 0 }); a.cmin += q.cKind[k].s / 60; a.cdist += distIn(q.cKind[k].m); }); });
    return o;
  }
  // the activities to stack for a range and measure, biggest first; past four, the smallest fold into "Other cardio".
  // Shades of the one slate (darkest at the base), so the bars still read as one amount.
  function cardioStack(ws, key) {
    var by = cardioBy(ws), ks = Object.keys(by).filter(function (k) { return by[k][key] > 0; }).sort(function (a, b) { return by[b][key] - by[a][key] || (a === 'Other') - (b === 'Other'); });
    if (ks.length > 4) ks = ks.slice(0, 3).concat(['Other']);
    else if (ks.indexOf('Other') >= 0) ks = ks.filter(function (k) { return k !== 'Other'; }).concat(['Other']);
    // brand.css: --cardio-2 to -4 step lighter from the slate in both themes
    // short names (Run, Ride, Row, Walk, Swim, Other) in the key and the margin alike, so the two match and fit (I-131)
    return ks.map(function (k, i) { return { k: k, label: k, color: i ? 'var(--cardio-' + (i + 1) + ')' : 'var(--load-bar)' }; });
  }
  function kindOfStack(stack, k) { return stack.some(function (o) { return o.k === k; }) ? k : 'Other'; }
  function loadVal(key, wk) {
    return key === 'vol' ? f0(wk.vol) + ' ' + WU : key === 'sets' ? f0(wk.sets) + ' working sets' : key === 'cmin' ? fMinH(wk.cmin) + ' of cardio' : fDistN(wk.cdist) + ' ' + DU;
  }
  function weeklyLoad(r, w, metric) {
    metric = metric || state.loadMetric;
    var pad = { l: 34, r: 56, t: 8, b: 0 };
    var x = effortX(r, w, pad), weeks = [];
    // One colour (owner, 20 Dec): this chart asks whether load is rising, so its answer is bar height against the
    // averages. Colouring weeks by the workouts-per-week target mixed in a second question that Consistency answers,
    // and made a near-average week look bad. Slate, not teal: teal means "done / on target" (I-115).
    var LOAD_COL = 'var(--load-bar)';  // brand.css: slate, darker in dark mode so the white average line reads over it
    // a week's totals: working sets, volume, and (I-123) cardio minutes and distance in the user's unit
    var wkOf = function (d, list) {
      var t = { d: d, n: list.length, sets: 0, vol: 0, cmin: 0, cdist: 0, by: cardioBy(list) };
      list.forEach(function (q) { t.sets += q.workingSets; t.vol += q.volume; t.cmin += q.cSecs / 60; t.cdist += distIn(q.cDist); });
      return t;
    };
    for (var k = r.start; k <= r.end; k += 7) weeks.push(wkOf(k, workoutsIn(k, k + 6)));
    // the week in progress (owner, 19 Dec): an outlined bar on the band, as on Consistency; not in either average
    var wipWk = r.live ? wkOf(r.wipStart, wipWorkouts(r)) : null;
    var prev = r.hasPrev ? periodStats(r.prevStart, r.prevEnd) : null;
    var prevC = prev ? wkOf(r.prevStart, prev.list) : null;
    // no cardio before this period: nothing to compare, rather than a prior average of 0 (code review, 21 Dec)
    if (prevC && !prevC.cmin && !prevC.cdist) prevC = null;
    var cardio = metric === 'cmin' || metric === 'cdist';
    var stack = cardio ? cardioStack(workoutsIn(r.start, r.end).concat(r.live ? wipWorkouts(r) : []), metric) : null;
    // One measure at a time (pills above the chart): weekly sets and weekly volume rise and fall together,
    // so two stacked panels mostly repeated each other.
    var panels = [
      { key: 'sets', label: 'Working sets', fmt: f0, prevAvg: prev ? prev.sets / r.weeks : null },
      { key: 'vol', label: 'Volume (' + WU + ')', fmt: fVolK, prevAvg: prev ? prev.volume / r.weeks : null },
      { key: 'cmin', label: 'Cardio minutes', fmt: f0, lab: function (v) { v = Math.round(v); return v >= 60 ? Math.floor(v / 60) + 'h ' + (v % 60) + 'm' : v + ' min'; }, prevAvg: prevC ? prevC.cmin / r.weeks : null },
      { key: 'cdist', label: 'Distance (' + DU + ')', fmt: fDistN, lab: function (v) { return fDistN(v) + ' ' + DU; }, prevAvg: prevC ? prevC.cdist / r.weeks : null }
    ].filter(function (p) { return p.key === metric; });
    var panelH = 130, gap = 18, axisY = panels.length * (panelH + gap), H = axisY + 20;
    var svg = svgBox(w, H, ({ vol: 'Volume', sets: 'Working sets', cmin: 'Cardio minutes', cdist: 'Cardio distance' })[metric] + ' per week, with this period’s and the prior period’s weekly averages');
    var bw = Math.max(3, Math.min(26, (x(r.start + 7) - x(r.start)) * 0.6));
    panels.forEach(function (p, i) {
      var y0 = i * (panelH + gap), base = y0 + gap + panelH - pad.b;
      var vals = weeks.map(function (wk) { return wk[p.key]; }), avg = vals.reduce(function (a, v) { return a + v; }, 0) / vals.length;
      var maxV = Math.max.apply(null, vals.concat([p.prevAvg || 0, 1, wipWk ? wipWk[p.key] : 0]));
      var ticks = niceTicks(0, maxV, 2);
      // a tick above the tallest bar when the top one sits far below it (critique, 21 Dec: 0 and 100 under bars of 180)
      if (ticks.length >= 2 && ticks[ticks.length - 1] < maxV * 0.7) ticks.push(ticks[ticks.length - 1] + ticks[1] - ticks[0]);
      var top = Math.max(maxV * 1.06, ticks[ticks.length - 1]);
      var lab = p.lab || p.fmt, tickF = function (v) { return Number.isInteger(v) ? f0(v) : p.fmt(v); };
      var y = lin(0, top, base, y0 + gap + pad.t);
      // the verdict on the chart (critique, 20 Dec): this period's weekly average against the prior period's
      var chg = p.prevAvg ? (avg - p.prevAvg) / p.prevAvg * 100 : null;
      svg.appendChild(s('text', { x: 0, y: y0 + 13, cls: 'rowhead' }, [s('tspan', { text: p.label, style: 'fill:var(--text);font-weight:700' }), s('tspan', { text: ' per week' }),
        chg !== null ? s('tspan', { text: ' · avg ' }) : null, chg !== null ? s('tspan', { text: (chg >= 0 ? '+' : '−') + f0(Math.abs(chg)) + '%', style: 'fill:var(--text);font-weight:700' }) : null,
        chg !== null ? s('tspan', { text: ' vs prior ' + fWeeks(r.weeks) }) : null].filter(Boolean)));
      ticks.forEach(function (v) { svg.appendChild(s('text', { x: pad.l - 6, y: v ? y(v) + 3 : y(v) - 2, 'text-anchor': 'end', text: tickF(v) })); });  // 0 sits just above the baseline
      svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: base, y2: base, stroke: 'var(--rule)' }));
      weeks.forEach(function (wk) {
        var xx = x(wk.d + 3);
        if (wk[p.key] > 0 && stack) stackBar(svg, xx - bw / 2, bw, base, y, wk, p.key, stack);
        else if (wk[p.key] > 0) svg.appendChild(s('path', { d: barPath(xx - bw / 2, bw, base, y(wk[p.key])), fill: LOAD_COL }));
        var hit = s('rect', { cls: 'hit', x: xx - Math.max(8, bw / 2), y: y0 + gap, width: Math.max(16, bw), height: panelH });
        interact(hit, function () {
          return ['Week of ' + fDateLong(wk.d), loadVal(p.key, wk), stack && stack.length > 1 ? kindLine(wk, p.key) : null, wk.n + ' workout' + (wk.n === 1 ? '' : 's') + ' · ' + loadVal(LOAD_PAIR[p.key], wk)].filter(Boolean);
        }, null, 'Week of ' + fDate(wk.d) + ': ' + loadVal(p.key, wk) + (stack && stack.length > 1 && wk[p.key] > 0 ? ' (' + kindLine(wk, p.key) + ')' : ''));
        svg.appendChild(hit);
      });
      if (wipWk) {
        var wx = x(wipWk.d + 3);
        wipBand(svg, x, r, y0 + gap, base);
        if (wipWk[p.key] > 0) svg.appendChild(s('path', { d: barPath(wx - bw / 2 + 0.75, bw - 1.5, base - 0.75, y(wipWk[p.key]) + 0.75), fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.5 }));
        var wh = s('rect', { cls: 'hit', x: wx - Math.max(8, bw / 2), y: y0 + gap, width: Math.max(16, bw), height: panelH });
        interact(wh, function () {
          return ['Week of ' + fDateLong(wipWk.d) + ' (in progress)', loadVal(p.key, wipWk) + ' so far', wipWk.n + ' workout' + (wipWk.n === 1 ? '' : 's'), WIP_TIP];
        }, null, 'This week so far: ' + loadVal(p.key, wipWk));
        svg.appendChild(wh);
      }
      // the higher line's label sits above it, the lower one's below; when the two averages are close, the
      // labels are pushed apart so they keep a full line between them
      var prevUp = p.prevAvg !== null && p.prevAvg > avg;
      var ya = y(avg) + (prevUp ? 10 : -2), yp = p.prevAvg !== null ? y(p.prevAvg) + (prevUp ? -2 : 10) : null;
      // cardio labels carry a unit, so they take two lines ("avg" over "2 h 10 min") to fit the right margin on a phone
      var two = !!p.lab, gapL = two ? 26 : 14, yaOwn = ya, priorLabel = p.prevAvg !== null;
      if (yp !== null && Math.abs(ya - yp) < gapL) { var mid = (ya + yp) / 2, sg = prevUp ? 1 : -1; ya = mid + sg * gapL / 2; yp = mid - sg * gapL / 2; }
      // Keep both labels between the header line and the baseline (release QA, 21 Dec: a prior average near the top
      // of the scale printed "prior" over the header's "vs prior 12 weeks"). The upper label's first line stays a
      // line below the header; the lower label's last line stays on or above the baseline; then they keep their gap.
      var lift = two ? 12 : 0, minTop = y0 + 13 + 13, maxBot = base - 2;
      if (yp === null) { if (ya - lift < minTop) ya = minTop + lift; if (ya > maxBot) ya = maxBot; }
      else {
        var hi = prevUp ? yp : ya, lo = prevUp ? ya : yp;  // the upper label stacks upwards, the lower one downwards
        if (hi - lift < minTop) hi = minTop + lift;
        if (lo + lift > maxBot) lo = maxBot - lift;
        if (lo - hi < gapL) lo = Math.min(maxBot - lift, hi + gapL);
        if (prevUp) { yp = hi; ya = lo; } else { ya = hi; yp = lo; }
        // a panel too short for both: this period's label stays where it belongs and the prior one goes (its
        // dotted line and the legend still show it), rather than two labels printed over each other (code review, 21 Dec)
        if (lo - hi < gapL - 0.5) {
          priorLabel = false;
          var up1 = !prevUp;
          ya = Math.min(Math.max(yaOwn, minTop + (up1 ? lift : 0)), maxBot - (up1 ? 0 : lift));
        }
      }
      // above its line, a two-line label stacks upwards; below, downwards
      var avgLabel = function (yy, up, word, val, style) {
        if (!two) return s('text', { x: w - pad.r + 4, y: yy, text: word + ' ' + val, style: style });
        return s('text', { x: w - pad.r + 4, y: up ? yy - 12 : yy, style: style }, [s('tspan', { text: word }), s('tspan', { x: w - pad.r + 4, dy: 12, text: val })]);
      };
      // each average line sits on a halo of the panel colour, so it stays readable where it crosses the bars
      var halo = function (yy) { svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: yy, y2: yy, stroke: 'var(--bg)', 'stroke-width': 4 })); };
      if (p.prevAvg !== null) {
        halo(y(p.prevAvg));
        svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: y(p.prevAvg), y2: y(p.prevAvg), stroke: 'var(--text-muted)', 'stroke-dasharray': '2 3', opacity: 0.6 }));
        if (priorLabel) svg.appendChild(avgLabel(yp, !prevUp ? false : true, 'prior', lab(p.prevAvg)));
      }
      halo(y(avg));
      svg.appendChild(s('line', { x1: pad.l, x2: w - pad.r, y1: y(avg), y2: y(avg), stroke: 'var(--text)', 'stroke-dasharray': '5 3', 'stroke-width': 1.2 }));
      svg.appendChild(avgLabel(ya, !prevUp, 'avg', lab(avg), 'fill:var(--text);font-weight:700'));
      if (stack && stack.length > 1 && avg > 0) {
        // the space each average label takes, [top, bottom]: above its line a two-line label stacks upwards
        // (plus 5px each side, so an activity's name doesn't read as part of an average label)
        var span = function (yy, up) { return !two ? [yy - 14, yy + 8] : up ? [yy - 26, yy + 8] : [yy - 14, yy + 20]; };
        var taken = [span(ya, !prevUp)];
        if (p.prevAvg !== null && priorLabel) taken.push(span(yp, prevUp));
        // every name stays below the avg line, as the shares it stands for do (code review, 21 Dec): a name
        // that would be pushed above it is left to the key
        stackLabels(svg, weeks, p.key, stack, y, w - pad.r + 4, taken, Math.max(minTop, y(avg) + 10), maxBot);
      }
    });
    if (!wipWk) wipBand(svg, x, r, 0, axisY);
    xAxis(svg, x, r.start, r.viewEnd, axisY, w, 'Week');
    return svg;
  }
  // a week's cardio bar, stacked by activity from the base up; only the top piece has the rounded end
  function stackBar(svg, x0, bw, base, y, wk, key, stack) {
    var parts = stackParts(wk, key, stack);
    parts.forEach(function (pt, i) {
      var lo = y(pt.lo), hi = y(pt.hi);
      if (i === parts.length - 1) svg.appendChild(s('path', { d: barPath(x0, bw, lo, hi), fill: pt.o.color }));
      // a 1.5px gap of the panel between activities, so neighbouring greys read as separate parts (release QA, 21 Dec)
      else svg.appendChild(s('rect', { x: x0, y: hi + 1.5, width: bw, height: Math.max(0, lo - hi - 1.5), fill: pt.o.color }));
    });
  }
  // a week's stacked pieces from the base up: { o: the stack entry, lo, hi } in the measure's units
  function stackParts(wk, key, stack) {
    var v = {}; stack.forEach(function (o) { v[o.k] = 0; });
    Object.keys(wk.by).forEach(function (k) { v[kindOfStack(stack, k)] = (v[kindOfStack(stack, k)] || 0) + wk.by[k][key]; });
    var acc = 0;
    return stack.filter(function (o) { return v[o.k] > 0; }).map(function (o) { var pt = { o: o, lo: acc, hi: acc + v[o.k] }; acc += v[o.k]; return pt; });
  }
  // I-130 (critique, 21 Dec): each activity named in the right margin, so the greys don't lean on the key. A
  // label sits level with the middle of its activity's weekly average, stacked in the bars' order, so together
  // they fill up to the "avg" line (the latest bar often holds one activity only). Labels keep 12px apart and
  // clear of the average labels that share the margin; one that can't fit is left to the key.
  function stackLabels(svg, weeks, key, stack, y, xL, taken, minTop, maxBot) {
    var tot = {}; stack.forEach(function (o) { tot[o.k] = 0; });
    weeks.forEach(function (wk) { stackParts(wk, key, stack).forEach(function (pt) { tot[pt.o.k] += pt.hi - pt.lo; }); });
    var acc = 0, labs = stack.map(function (o) {
      var v = tot[o.k] / weeks.length, mid = acc + v / 2; acc += v;
      return v > 0 ? { o: o, want: y(mid) + 4 } : null;
    }).filter(Boolean).reverse();  // top piece first
    var hit = function (c) { for (var i = 0; i < taken.length; i++) if (c - 9 < taken[i][1] + 1 && c + 3 > taken[i][0] - 1) return taken[i]; return null; };
    // down the margin: each at its place or the first clear spot below the one above it
    var prevB = -Infinity;
    labs.forEach(function (l) { var c = Math.max(l.want, prevB + 12, minTop), t; while ((t = hit(c))) c = t[1] + 10; l.y = c; prevB = c; });
    // then back up from the baseline for any pushed past it
    var nextB = Infinity;
    for (var i = labs.length - 1; i >= 0; i--) {
      var c = Math.min(labs[i].y, nextB - 12, maxBot), t;
      while ((t = hit(c))) c = t[0] - 4;
      labs[i].y = c; nextB = c;
    }
    labs.forEach(function (l, i) {
      if (l.y < minTop || l.y > maxBot || hit(l.y) || (i && l.y - labs[i - 1].y < 12)) return;
      // I-131: a swatch of the activity's shade ties the name to its part of the bars; the short name (Run, Ride,
      // Row, Walk, Swim, as in the key) leaves room for it in the 56px margin
      svg.appendChild(s('rect', { x: xL, y: l.y - 7.5, width: 7, height: 7, rx: 1.5, fill: l.o.color }));
      svg.appendChild(s('text', { x: xL + 10, y: l.y, text: l.o.label }));
    });
  }
  function kindLine(wk, key) {
    return Object.keys(wk.by).filter(function (k) { return wk.by[k][key] > 0; }).sort(function (a, b) { return wk.by[b][key] - wk.by[a][key]; })
      .map(function (k) { return cardioName(k) + ' ' + (key === 'cmin' ? fMinH(wk.by[k].cmin) : fDistN(wk.by[k].cdist) + ' ' + DU); }).join(' · ');
  }
  // ── I-108: pace, minutes per working set ────────────────────────────────────────────────────────────
  // A workout's pace is its length over its working sets, so rests, warm-ups and set-up all count. A workout
  // of one main focus (push, pull or legs; core and cardio sets don't change that) takes that focus's colour;
  // a workout of two is "mixed". Each focus's average weighs workouts by their sets (total minutes ÷ total sets).
  var PACE_FOCI = ['Push', 'Pull', 'Legs'];
  var PACE_COL = { Push: 'var(--f-push, #3E5BD6)', Pull: 'var(--f-pull, #946A00)', Legs: 'var(--f-legs, #B8358A)' };
  function paceOf(q) { return q.dur !== null && q.dur > 0 && q.workingSets > 0 ? q.dur / q.workingSets : null; }
  function paceAvg(L) { var d = 0, n = 0; L.forEach(function (q) { if (paceOf(q) !== null) { d += q.dur; n += q.workingSets; } }); return n ? d / n : null; }
  function paceFocus(q) { var g = q.groups.filter(function (f) { return PACE_FOCI.indexOf(f) >= 0; }); return g.length === 1 ? g[0] : null; }
  // the foci with at least two paced workouts in the list, slowest first
  function paceFoci(L) {
    return PACE_FOCI.map(function (f) {
      var q = L.filter(function (w) { return paceFocus(w) === f && paceOf(w) !== null; });
      return q.length >= 2 ? { f: f, v: paceAvg(q), n: q.length } : null;
    }).filter(Boolean).sort(function (a, b) { return b.v - a.v; });
  }
  // I-123 (QA): a year of workouts on a phone made the 4-workout average zigzag through a cloud of dots. The
  // average widens so each window spans about 25px (the legend says how many workouts), and dense dots shrink.
  // critique (21 Dec): 25px a window, so desktop smooths too (12px still left a 4-workout zigzag at 52 weeks)
  function paceWin(w, n) { return Math.max(ROLL, Math.min(20, Math.ceil(n * 25 / Math.max(1, w - 92 - 34)))); }  // 20 at most: wider flattened a year on a phone
  function pacedIn(ws) { return ws.filter(function (q) { return paceOf(q) !== null; }).length; }
  function paceChart(r, w, ws) {
    var narrow = w < 560, pr = 92, pad = { l: 34, r: pr, t: narrow ? 44 : 30, b: 20 };
    var perPx = pacedIn(ws) / Math.max(1, w - pr - pad.l), win = paceWin(w, pacedIn(ws)), dense = perPx > 0.35;
    // I-130 (critique, 21 Dec): about one workout a pixel (Morgan's 52 weeks on a phone) was still a cloud, so
    // crowded dots fade right back and the average line carries the chart; a focus label lights its dots up again
    var crowd = perPx > 0.9;
    var H = narrow ? 214 : 200, svg = svgBox(w, H, 'Minutes per working set for each workout, coloured by focus, with a ' + win + '-workout average');
    var x = effortX(r, w, pad), wip = wipWorkouts(r);
    var cur = ws.filter(function (q) { return paceOf(q) !== null; }), wipP = wip.filter(function (q) { return paceOf(q) !== null; });
    var prevL = r.hasPrev ? workoutsIn(r.prevStart, r.prevEnd) : [];
    var pNow = paceAvg(cur), pPrev = r.hasPrev ? paceAvg(prevL) : null;
    var pv = cur.map(paceOf), roll = pv.map(function (v, i) { var s2 = pv.slice(Math.max(0, i - win + 1), i + 1); return s2.reduce(function (p, c) { return p + c; }, 0) / s2.length; });
    // header: duration (what the old chart showed) and pace, each with its change vs the prior period.
    // Plain, not coloured: a longer workout or a slower pace isn't better or worse.
    var dCur = ws.map(function (q) { return q.dur; }).filter(function (v) { return v !== null; }), dPrev = prevL.map(function (q) { return q.dur; }).filter(function (v) { return v !== null; });
    var mean = function (a) { return a.length ? a.reduce(function (p, c) { return p + c; }, 0) / a.length : null; };
    var dA = mean(dCur), dP = mean(dPrev);
    var chg = function (d, fmt) { return d === null ? null : s('tspan', { text: '  ' + (Math.abs(d) < (fmt === f0 ? 0.5 : 0.05) ? '±0' : (d > 0 ? '+' : '−') + fmt(Math.abs(d))) + ' vs prior', style: 'font-weight:700;fill:var(--text)' }); };
    if (dA !== null) svg.appendChild(s('text', { x: 0, y: 15, cls: 'rowhead' }, [s('tspan', { text: 'avg ' + f0(dA) + ' min per workout' }), chg(dP === null ? null : Math.round(dA) - Math.round(dP), f0)].filter(Boolean)));
    if (pNow !== null) svg.appendChild(s('text', narrow ? { x: 0, y: 32, cls: 'rowhead' } : { x: w, y: 15, 'text-anchor': 'end', cls: 'rowhead' },
      [s('tspan', { text: 'avg ' + f1(pNow) + ' min per set' }), chg(pPrev === null ? null : pNow - pPrev, f1)].filter(Boolean)));
    if (!cur.length && !wipP.length) return svg;
    // scale: zoomed to the data (pace is a rate on a line, not a bar, so it needn't start at 0). The top clears
    // nearly every workout; the rare one above it (a long session of very few sets) sits on the top edge with
    // a caret, and its tip gives the real value.
    var all = pv.concat(wipP.map(paceOf)).slice().sort(function (a, b) { return a - b; });
    var q95 = all[Math.min(all.length - 1, Math.floor(all.length * 0.95))];
    var hi = Math.ceil(Math.max(q95 * 1.08, Math.max.apply(null, roll.concat([pPrev || 0])) * 1.05));
    var lo = Math.max(0, Math.floor((Math.min(all[0], pPrev === null ? Infinity : pPrev) - 0.15) * 2) / 2);  // to the half minute
    if (hi - lo < 2) hi = lo + 2;
    var step = hi - lo > 6 ? 2 : 1, y = lin(lo, hi, H - pad.b, pad.t);
    for (var v = Math.ceil(lo); v <= hi; v += step) {
      svg.appendChild(s('line', { x1: pad.l, x2: w - pr, y1: y(v), y2: y(v), stroke: 'var(--rule)', opacity: 0.6 }));
      svg.appendChild(s('text', { x: pad.l - 6, y: y(v) + 3, 'text-anchor': 'end', text: v }));
    }
    if (lo % 1) svg.appendChild(s('line', { x1: pad.l, x2: w - pr, y1: y(lo), y2: y(lo), stroke: 'var(--rule)' }));
    wipBand(svg, x, r, pad.t - 6, H - pad.b);
    xAxis(svg, x, r.start, r.viewEnd, H - pad.b, w);
    if (pPrev !== null) svg.appendChild(s('line', { x1: pad.l, x2: w - pr, y1: y(pPrev), y2: y(pPrev), stroke: 'var(--text-muted)', 'stroke-dasharray': '2 3' }));
    // dots, one group per focus so a takeaway name or a margin label can light its workouts up (I-105)
    var groups = {};
    var grp = function (k) { return groups[k] || (groups[k] = svg.appendChild(s('g', { 'data-hl': k }))); };
    var dot = function (q) {
      var p = paceOf(q), f = paceFocus(q), over = p > hi, cy = y(Math.min(p, hi));
      var g = grp(f || 'Mixed');
      g.appendChild(f ? s('circle', { cx: x(q.d), cy: cy, r: crowd ? 2 : dense ? 2.5 : 3.5, fill: PACE_COL[f], opacity: crowd ? 0.35 : dense ? 0.75 : null, cls: crowd ? 'crowd' : null })
        : s('circle', { cx: x(q.d), cy: cy, r: dense ? 2 : 3, fill: 'var(--bg)', stroke: 'var(--text-muted)', 'stroke-width': dense ? 1 : 1.25, opacity: crowd ? 0.35 : null, cls: crowd ? 'crowd' : null }));
      if (over) g.appendChild(s('path', { d: 'M' + (x(q.d) - 3.5) + ',' + (cy - 6) + 'l3.5,-4l3.5,4', fill: 'none', stroke: f ? PACE_COL[f] : 'var(--text-muted)', 'stroke-width': 1.5 }));
      var hit = s('circle', { cls: 'hit', cx: x(q.d), cy: cy, r: 8 });
      interact(hit, function () { return [fDateLong(q.d) + ' · ' + q.title, f1(p) + ' min per working set', f0(q.dur) + ' min · ' + q.workingSets + ' working set' + (q.workingSets === 1 ? '' : 's'), f ? f + ' workout' : 'Mixed: ' + q.groups.join(', ')]; }, function () { openDetail(q.id); });
      svg.appendChild(hit);
    };
    cur.forEach(dot); wipP.forEach(dot);
    if (cur.length > 1) svg.appendChild(s('path', { d: pathOf(cur.map(function (q, i) { return [x(q.d), y(Math.min(roll[i], hi))]; })), fill: 'none', stroke: 'var(--text)', 'stroke-width': 1.75 }));
    // each focus's average this period as a tick and label in the right margin, pushed apart to 13px
    var pf = paceFoci(ws), lastY = -Infinity, view = els.view;
    var hlOff = function () { view.classList.remove('hl-on'); Array.prototype.forEach.call(view.querySelectorAll('.hl'), function (el) { el.classList.remove('hl'); }); };
    // I-131: averages that land within 3px of each other share the tick's length, side by side, so a tie reads as
    // one two-colour tick rather than one colour hiding the other (Morgan: Legs and Push both 3.8)
    var tys = pf.map(function (o) { return y(Math.min(Math.max(o.v, lo), hi)); }), tick = pf.map(function () { return { i: 0, n: 1 }; });
    for (var ti = 0; ti < pf.length;) {
      var tj = ti; while (tj + 1 < pf.length && Math.abs(tys[tj + 1] - tys[ti]) < 3) tj++;
      for (var tk = ti; tk <= tj; tk++) tick[tk] = { i: tk - ti, n: tj - ti + 1 };
      ti = tj + 1;
    }
    pf.forEach(function (o, oi) {
      var ty = tys[oi], ly = Math.max(ty + 4, lastY + 13); lastY = ly;
      var seg = 10 / tick[oi].n, tx = w - pr + 4 + tick[oi].i * seg;
      var lab = s('g', { 'data-hl': o.f, cls: 'pace-lab', tabindex: 0, role: 'img', 'aria-label': o.f + ' workouts: ' + f1(o.v) + ' minutes per working set on average' });  // I-122
      lab.appendChild(s('line', { x1: tx, x2: tx + seg, y1: tys[tick[oi].i ? oi - tick[oi].i : oi], y2: tys[tick[oi].i ? oi - tick[oi].i : oi], stroke: PACE_COL[o.f], 'stroke-width': 2.5 }));
      // a dot of the focus's colour before each name (critique, 22 Dec): with tied ticks or labels pushed away from
      // their tick, the colour still says which line is which
      lab.appendChild(s('circle', { cx: w - pr + 21, cy: ly - 4, r: 3, fill: PACE_COL[o.f] }));
      lab.appendChild(s('text', { x: w - pr + 27, y: ly, style: 'fill:var(--text);font-weight:700', text: o.f + ' ' + f1(o.v) }));
      var on = function () { hlOff(); view.classList.add('hl-on'); Array.prototype.forEach.call(view.querySelectorAll('[data-hl="' + o.f + '"]'), function (el) { el.classList.add('hl'); }); };
      lab.addEventListener('mouseenter', on); lab.addEventListener('mouseleave', hlOff);
      lab.addEventListener('focus', on); lab.addEventListener('blur', hlOff);
      svg.appendChild(lab);
    });
    return svg;
  }
  function viewEffort(r) {
    var ws = workoutsIn(r.start, r.end);
    var sec = h('section');
    els.view.appendChild(sec);
    var loaded = hasLoad(r);
    var w = widthOf(sec), pad = { l: 34, r: 56, t: 10, b: 20 };
    // I-123: cardio time and distance per week, when the range has cardio. It leads the tab for someone whose
    // workouts are mostly cardio (half or more cardio-only), and follows the weekly load chart otherwise.
    var cw = ws.filter(function (q) { return q.cSecs > 0 || q.cDist > 0; });
    var cardioLed = cw.length > 0 && ws.filter(function (q) { return q.groups.length === 1 && q.groups[0] === 'Cardio'; }).length * 2 >= ws.length;
    var cardioSec = function () {
      var hasDist = cw.some(function (q) { return q.cDist > 0; });
      if (!hasDist || !cw.some(function (q) { return q.cSecs > 0; })) state.cardioMetric = hasDist ? 'cdist' : 'cmin';
      sec.appendChild(chartTitle('Q4', 'How much ', 'cardio', ' do I do each week?'));
      if (hasDist && cw.some(function (q) { return q.cSecs > 0; })) sec.appendChild(h('div', { cls: 'ctl-bar tight' }, segControl('Measure', [['cmin', 'Time'], ['cdist', 'Distance (' + DU + ')']], state.cardioMetric, function (v) { state.cardioMetric = v; })));
      var stk = cardioStack(ws.concat(r.live ? wipWorkouts(r) : []), state.cardioMetric);
      var prevCardio = r.hasPrev && workoutsIn(r.prevStart, r.prevEnd).some(function (q) { return q.cSecs > 0 || q.cDist > 0; });
      sec.appendChild(legend((stk.length > 1 ? stk.map(function (o) { return { color: o.color, label: o.label }; }) : []).concat([{ shape: 'dash', color: 'var(--text)', label: 'Avg this period' }, prevCardio ? { shape: 'dotted', color: 'var(--text-muted)', label: 'Avg prior ' + fWeeks(r.weeks) } : null, wipKey(r)]).filter(Boolean)));
      sec.appendChild(weeklyLoad(r, w, state.cardioMetric));
      sec.appendChild(h('p', { cls: 'note', text: 'Cardio sets in any workout, by the time and distance logged in Hevy, stacked by activity: a kilometre cycled isn’t a kilometre run. Warm-up sets are left out.' }));
    };
    if (cardioLed) cardioSec();
    if (loaded || !ws.length) {
      sec.appendChild(chartTitle('Q4', 'How ', 'hard', ' am I working? Volume per workout, by focus'));
      // I-99: the definition is a note, the key only names marks
      sec.appendChild(h('p', { cls: 'note', text: 'Volume is ' + WU + ' × reps of working sets. Each focus has its own scale. Select a dot to open the workout.' }));
      sec.appendChild(legend([{ color: 'var(--text-muted)', label: 'Workout' }, { shape: 'line', color: 'var(--good)', label: ROLL + '-workout avg, same focus' }, r.hasPrev ? { shape: 'dotted', color: 'var(--text-muted)', label: 'Avg prior ' + fWeeks(r.weeks) } : null, noLoadKey(r), wipKey(r)].filter(Boolean)));
      sec.appendChild(focusVolumeRows(r, w, false));
    } else {
      sec.appendChild(chartTitle('Q4', 'How ', 'hard', ' am I working?'));
      sec.appendChild(h('p', { cls: 'note', text: NO_LOAD_NOTE }));
    }
    if (ws.length) {
      // weekly load (working sets only when the range has no volume to measure)
      sec.appendChild(chartTitle('Q4', 'Is my weekly ', 'load', ' rising?'));
      if (loaded) sec.appendChild(h('div', { cls: 'ctl-bar tight' }, segControl('Measure', [['sets', 'Working sets'], ['vol', 'Volume (' + WU + ')']], state.loadMetric, function (v) { state.loadMetric = v; })));
      sec.appendChild(legend([].concat([{ shape: 'dash', color: 'var(--text)', label: 'Avg this period' }, r.hasPrev ? { shape: 'dotted', color: 'var(--text-muted)', label: 'Avg prior ' + fWeeks(r.weeks) } : null, wipKey(r)].filter(Boolean))));  // I-96: the keys match the lines
      sec.appendChild(weeklyLoad(r, w, loaded ? null : 'sets'));
      if (cw.length && !cardioLed) cardioSec();
      // I-108: minutes per working set (pace), by workout focus, in place of a near-flat duration line that
      // repeated the Avg duration tile. Duration itself stays, in the header.
      sec.appendChild(chartTitle('Q4', 'Am I ', 'resting', ' more or less? Minutes per working set'));
      // every focus with a coloured dot gets a key, even from one workout (release QA: Sam's first two dots were
      // blue and brown with no key); the focus averages at the right still need two (paceFoci)
      var pf = PACE_FOCI.filter(function (f) { return ws.concat(wipWorkouts(r)).some(function (q) { return paceFocus(q) === f && paceOf(q) !== null; }); });
      sec.appendChild(legend(pf.map(function (f) { return { color: PACE_COL[f], label: f }; }).concat([
        // shorter labels on a phone, so the key takes two lines rather than three (critique, 21 Dec)
        { shape: 'ring', color: 'var(--text-muted)', label: pf.length ? (w < 560 ? 'Mixed' : 'Mixed or other') : 'Workout' },
        { shape: 'line', color: 'var(--text)', label: paceWin(w, pacedIn(ws)) + '-workout avg' },
        r.hasPrev ? { shape: 'dotted', color: 'var(--text-muted)', label: (w < 560 ? 'Prior ' : 'Avg prior ') + fWeeks(r.weeks) } : null, wipKey(r)]).filter(Boolean)));
      sec.appendChild(paceChart(r, w, ws));
      sec.appendChild(h('p', { cls: 'note', text: 'Minutes per working set: workout length ÷ working sets, so rests, warm-ups and set-up all count. Lower is a denser workout. A workout of one focus takes its colour; the ticks at the right are each focus’s average this period.' }));
    }
    if (!ws.length) return r.phrase + ': there are no workouts.';
    var base = effortText(r, ws);
    if (!cw.length) return base;
    // I-123: the cardio sentence; for a mostly-cardio lifter it comes first
    var wk = function (list, key) { return list.reduce(function (a, q) { return a + (key === 'cmin' ? q.cSecs / 60 : distIn(q.cDist)); }, 0) / r.weeks; };
    var cmin = wk(ws, 'cmin'), cdist = wk(ws, 'cdist');
    var pl = r.hasPrev ? workoutsIn(r.prevStart, r.prevEnd) : [], pmin = pl.length ? wk(pl, 'cmin') : 0;
    var chg = pmin > 0 ? (cmin - pmin) / pmin * 100 : null;
    // distance per activity (a km cycled isn't a km run): the two biggest, named
    var byK = cardioBy(ws), dk = Object.keys(byK).filter(function (k) { return byK[k].cdist > 0; }).sort(function (a, b) { return byK[b].cdist - byK[a].cdist; }).slice(0, 2);
    var dTxt = dk.map(function (k) { return '**' + fDistN(byK[k].cdist / r.weeks) + ' ' + DU + '** ' + cardioName(k, true); }).join(' and ');
    var cs = '**' + fMinH(cmin) + '** of cardio a week on average' + (dTxt ? ', with ' + dTxt : '') +
      (chg !== null ? ' (time **' + (Math.round(chg) === 0 ? '±' : chg > 0 ? '+' : '−') + f0(Math.abs(chg)) + '%** vs prior ' + fWeeks(r.weeks) + ')' : '') + '.';
    var rest = base.slice((r.phrase + ': ').length);
    return cardioLed ? r.phrase + ': ' + cs + ' Across every workout, ' + rest.charAt(0).toLowerCase() + rest.slice(1) : base + ' Cardio: ' + cs;
  }
  // the Effort takeaway before cardio (I-123 moved it out of viewEffort)
  function effortText(r, ws) {
    var cur = periodStats(r.start, r.end), prev = r.hasPrev ? periodStats(r.prevStart, r.prevEnd) : null;
    // volume per workout leaves out no-load workouts, like the rows above. With no loaded workout at all
    // (bodyweight-only or cardio-only training) there is no volume to average or compare: say so instead
    // of "0 kg" and a 0 / 0 comparison (SetScape, 17 Dec 2026).
    var avgVol = function (p) { var n = p.list.filter(function (q) { return !q.noLoad; }).length; return n ? p.volume / n : null; };
    var avgV = avgVol(cur), avgS = cur.sets / cur.workouts;
    // I-95 (Effort review): a verdict first, in the form of the Overview and Balance takeaways, with whole
    // percentages as on the tiles and rows; volume in the rows' "k" form
    var pv = prev && prev.workouts ? avgVol(prev) : null, pct = function (v) { return (Math.round(v) === 0 ? '±' : v > 0 ? '+' : '−') + f0(Math.abs(v)) + '%'; };
    var sets = 'An average workout was **' + f0(avgS) + ' working sets** and **' + f0(cur.avgDur) + ' min**.';
    if (avgV === null) return r.phrase + ': ' + sets.charAt(0).toLowerCase() + sets.slice(1, -1) + '. No sets with added weight, so there is no volume (weight × reps) to show.' + paceLine(ws);
    if (!pv) return r.phrase + ': an average workout was **' + f0(avgS) + ' working sets**, **' + fVolK(avgV) + ' ' + WU + '** of volume and **' + f0(cur.avgDur) + ' min**.' + paceLine(ws);
    var d = (avgV - pv) / pv * 100, dw = cur.workouts - prev.workouts;
    var verdict = Math.abs(d) < EFFORT_FLAT_PCT ? 'workouts were about as heavy as before' : d > 0 ? 'workouts got heavier' : 'workouts got lighter';
    var out = r.phrase + ': ' + verdict + ', **' + fVolK(avgV) + ' ' + WU + '** each (**' + pct(d) + '**)' +
      (dw ? ', with **' + Math.abs(dw) + (dw > 0 ? ' more' : ' fewer') + '** of them' : '') + '.';
    // the focus whose average volume per workout moved most
    var moves = FOCI.filter(function (f) { return f !== 'Other'; }).map(function (f) {
      var a2 = focusAvgVolume(ws, f), b2 = focusAvgVolume(prev.list, f);
      return a2 && b2 ? { f: f, d: (a2 - b2) / b2 * 100 } : null;
    }).filter(Boolean).sort(function (p1, p2) { return Math.abs(p2.d) - Math.abs(p1.d); });
    if (moves.length > 1 && Math.abs(moves[0].d) >= EFFORT_FLAT_PCT) out += ' **' + moves[0].f + '** ' + (moves[0].d > 0 ? 'rose' : 'fell') + ' most (' + pct(moves[0].d) + ' per workout).';
    return out + ' ' + sets + paceLine(ws);
  }
  // I-108: which focus runs slowest per set, when two or more foci differ by 0.3 min or more
  function paceLine(ws) {
    var pf = paceFoci(ws);
    if (pf.length < 2 || pf[0].v - pf[pf.length - 1].v < 0.3) return '';
    var last = pf[pf.length - 1];
    return ' **' + pf[0].f + '** workouts run slowest: **' + f1(pf[0].v) + ' min** per working set (' + last.f + ' ' + f1(last.v) + ').';
  }

  // ======================================================================== WORKOUT DETAIL (drill-through)
  var lastFocus = null;
  // A mark that stands for several workouts (a weekday x time-of-day cell, a time-of-day total) opens this list
  // first; choosing a row opens that workout, whose sheet then offers a way back to the list.
  function openPicker(title, sub, list) {
    if (!list.length) return;
    if (list.length === 1) { openDetail(list[0].id); return; }
    hideTip();
    if (els.overlay.hidden) lastFocus = document.activeElement;
    var ov = els.overlay;
    ov.textContent = '';
    var close = h('button', { cls: 'close', 'aria-label': 'Close workout list', text: '×', onclick: closeDetail });
    var rows = list.slice().reverse();  // most recent first
    var again = function () { openPicker(title, sub, list); };
    var ul = h('ul', { cls: 'pick-list' }, rows.map(function (q) {
      return h('li', null, h('button', { cls: 'pick', onclick: function () { openDetail(q.id, again); } }, [
        h('span', { cls: 'pick-date', text: fDateLong(q.d) }),
        h('span', { cls: 'pick-title', text: q.title }),
        h('span', { cls: 'pick-meta', text: q.label + ' · ' + fTime(q.start) + (q.dur !== null ? ' · ' + f0(q.dur) + ' min' : '') + ' · ' + q.workingSets + ' working sets' })
      ]));
    }));
    var sheet = h('div', { cls: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title + ', ' + sub }, [
      h('div', { cls: 'sheet-hdr' }, [h('div', null, [h('h2', null, [title + ' ', h('span', { cls: 'cont', text: sub })]),
        h('div', { cls: 'lbl', style: 'margin-top:4px', text: 'Choose a workout to see its detail' })]), close]),
      ul
    ]);
    ov.appendChild(sheet);
    ov.hidden = false;
    ov.scrollTop = 0;
    var first = ul.querySelector('button');
    (first || close).focus();
  }
  // The workout sheet (I-114, 20 Dec 2026): a summary first (a two-line takeaway, the four tiles against the last
  // workout of the same focus, and one line per exercise beside the body map), then every set.
  // Records per set, worded as the PRs tile counts them: est. 1RM, heaviest weight, best set volume, most reps or
  // longest hold (heaviest weight counts since 21 Dec, I-61).
  var REC = [
    { k: 'prE', tag: '1RM', name: 'Est. 1RM PR', pr: true },
    { k: 'prW', tag: 'Wt', name: 'Heaviest weight PR', pr: true },
    { k: 'prV', tag: 'Vol', name: 'Set volume PR', pr: true },
    { k: 'prB', tag: 'Best', name: 'Best set PR (most reps or longest hold)', pr: true }
  ];
  function fSecs(secs) {  // 3:03, or 1:17:16 past an hour
    secs = Math.round(secs || 0);
    var p2 = function (n) { return ('0' + n).slice(-2); }, hh = Math.floor(secs / 3600), mm = Math.floor(secs % 3600 / 60);
    return (hh ? hh + ':' + p2(mm) : mm) + ':' + p2(secs % 60);
  }
  // metres as Hevy logs them, in the user's distance unit (I-09): "5.2 km" or "800 m"; "3.2 mi" or "0.50 mi"
  function fDist(m) {
    if (DU === 'mi') { var mi = m / 1609.344; return (mi < 1 ? mi.toFixed(2) : f1(mi)) + ' mi'; }
    return m >= 1000 ? f1(m / 1000) + ' km' : f0(m) + ' m';
  }
  // I-123: metres in the user's distance unit, as a number; and that number for a chart ("12.4", "128")
  function distIn(m) { return (m || 0) / (DU === 'mi' ? 1609.344 : 1000); }
  function fDistN(v) { return v >= 100 ? f0(v) : f1(v); }
  // minutes as "45 min" or "3 h 20 min"
  function fMinH(min) { min = Math.round(min || 0); return min >= 60 ? Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '') : min + ' min'; }
  // one exercise of a workout: its sets, records and change against the last time it was done
  function workoutExercises(w) {
    var out = [], cur = null;
    w.sets.forEach(function (st) {
      if (!cur || cur.order !== st.exOrder) { cur = { order: st.exOrder, ex: M.exercises[st.exId], name: st.exName, sets: [] }; out.push(cur); }
      cur.sets.push(st);
    });
    out.forEach(function (o) {
      var ex = o.ex, work = o.sets.filter(function (st) { return st.type !== 'warmup'; });
      o.nWork = work.length;
      o.se = ex ? ex.sessions.filter(function (q) { return q.wid === w.id; })[0] || null : null;
      o.bw = ex ? ex.bw.filter(function (q) { return q.wid === w.id; })[0] || null : null;
      o.rec = {};
      REC.forEach(function (rc) { var sts = work.filter(function (st) { return st[rc.k]; }); if (sts.length) o.rec[rc.k] = sts[sts.length - 1]; });
      o.pr = !!(o.rec.prB || (o.se && isPr(o.se)));
      if (o.se) {
        var top = o.se.topSet;
        o.line = o.nWork + ' set' + (o.nWork === 1 ? '' : 's') + ' · top ' + fKg(top.kg) + ' ' + uOf(ex) + ' × ' + top.reps + ' · est. 1RM ' + fKg(o.se.e1rm) + (o.se.reliable ? '' : '*');
        // vs the last session with a reliable est. 1RM (the Strength tab's change)
        if (o.se.reliable && o.se.change !== null) { o.chg = o.se.change; o.chgTxt = (o.chg > 0 ? '+' : o.chg < 0 ? '−' : '±') + fKg(Math.abs(o.chg)) + ' ' + WU; }
        o.prev = o.se.prevRel || null;  // I-120: the session the change is against, skipping sessions only over 12 reps
      } else if (o.bw) {
        o.line = o.nWork + ' set' + (o.nWork === 1 ? '' : 's') + ' · best ' + fBw(o.bw.value, o.bw.unit);
        var j = ex.bw.indexOf(o.bw), pb = j > 0 ? ex.bw[j - 1] : null; o.prev = pb;
        if (pb) { o.chg = o.bw.value - pb.value; o.chgTxt = (o.chg > 0 ? '+' : o.chg < 0 ? '−' : '±') + (o.bw.unit === 's' ? fSecs(Math.abs(o.chg)) : f0(Math.abs(o.chg)) + ' rep' + (Math.abs(o.chg) === 1 ? '' : 's')); }
      } else {
        var secs = 0, dist = 0, reps = 0;
        work.forEach(function (st) { secs += st.secs || 0; dist += st.dist || 0; reps += st.reps || 0; });
        o.line = !work.length ? 'Warm-up only' : [o.nWork > 1 ? o.nWork + ' sets' : null, secs ? fSecs(secs) + (secs >= 3600 ? '' : ' min') : null, dist ? fDist(dist) : null, reps && !secs ? f0(reps) + ' reps' : null].filter(Boolean).join(' · ') || o.nWork + ' set' + (o.nWork === 1 ? '' : 's');
        o.timed = true;
      }
    });
    return out;
  }
  // the record a set made, for the takeaway: "est. 1RM 197.2 kg"
  function recWords(k, st, o) {
    if (k === 'prE') return 'est. 1RM ' + fKg(st.e1rm) + ' ' + uOf(o && o.ex);
    if (k === 'prV') return 'set volume ' + fKg(st.vol) + ' ' + uOf(o && o.ex) + ' (' + fKg(st.kg) + ' × ' + st.reps + ')';
    if (k === 'prB') return o.bw ? fBw(o.bw.value, o.bw.unit) : 'best set';
    return 'heaviest weight ' + fKg(st.kg) + ' ' + uOf(o && o.ex);
  }
  function workoutTakeaway(w, exs) {
    var prs = exs.filter(function (o) { return o.pr; }), lines = [];
    if (prs.length) {
      lines.push('**' + prs.length + ' PR' + (prs.length === 1 ? '' : 's') + '**: ' + prs.map(function (o) {
        var ks = ['prE', 'prW', 'prV', 'prB'].filter(function (k) { return o.rec[k]; });
        return '**' + (o.ex ? o.ex.base : o.name) + '** ' + ks.map(function (k) { return recWords(k, o.rec[k], o); }).join(' and ');
      }).join('; ') + '.');
    } else lines.push('No PRs this workout.');
    var cmp = exs.filter(function (o) { return o.se && o.chg !== undefined; });
    if (cmp.length) {
      var up = cmp.filter(function (o) { return o.chg > 0.05; }), dn = cmp.filter(function (o) { return o.chg < -0.05; });
      var best = up.slice().sort(function (a, b) { return b.chg - a.chg; })[0];
      lines.push('Est. 1RM up on **' + up.length + ' of ' + cmp.length + '** lift' + (cmp.length === 1 ? '' : 's') + ' against the last time' + (dn.length ? ', down on ' + dn.length : '') + '.' +
        (best ? ' Biggest gain: **' + best.ex.base + '** ' + best.chgTxt + '.' : ''));
    }
    return h('p', { cls: 'takeaway w-take' }, rich(lines.join('\n')));
  }
  function openDetail(wid, back, backLabel) {
    var w = M.wById[wid];
    if (!w) return;
    hideTip();
    if (els.overlay.hidden) lastFocus = document.activeElement;
    var ov = els.overlay;
    ov.textContent = '';
    ov.scrollTop = 0;
    var close = h('button', { cls: 'close', 'aria-label': 'Close workout detail', text: '×', onclick: closeDetail });
    var exs = workoutExercises(w);
    // the last workout of the same focus, for the tiles' change (a mixed or "Other" workout has none)
    var g = w.groups.length === 1 && w.groups[0] !== 'Other' ? w.groups[0] : null;
    var idx = M.workouts.indexOf(w), P = null;
    if (g) for (var i = idx - 1; i >= 0; i--) if (M.workouts[i].groups.length === 1 && M.workouts[i].groups[0] === g) { P = M.workouts[i]; break; }
    var vs = P ? 'vs your last ' + g + ' workout' : null;
    var pip = function (cur, prev, opts) { return P ? deltaEl(cur, prev, Object.assign({ vs: vs }, opts)) : null; };
    var again = function () { openDetail(wid, back, backLabel); };
    var sheet = h('div', { cls: 'sheet w-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': w.title + ' on ' + fDate(w.d) }, [
      back ? h('button', { cls: 'back', text: '← ' + (backLabel || 'Back to the list'), onclick: back }) : null,
      h('div', { cls: 'sheet-hdr' }, [h('div', null, [h('h2', { text: w.title }),
        h('div', { cls: 'w-meta' }, [h('span', { text: fDateLong(w.d) + ' · ' + fTime(w.start) }), h('span', { cls: 'w-focus', text: w.label })])]), close]),
      h('div', { cls: 'kpis' }, [
        kpi('Duration', f0(w.dur), 'min', pip(w.dur, P && P.dur, { neutral: true, unit: ' min' })),
        kpi('Working sets|Sets', f0(w.workingSets), null, pip(w.workingSets, P && P.workingSets), 'sets'),
        w.noLoad ? kpi('Working volume|Volume', '—', null, h('div', { cls: 'delta', text: 'no added weight' })) :
          kpi('Working volume|Volume', kpiNum(w.volume), WU, pip(w.volume, P && !P.noLoad ? P.volume : null, { pct: true }), 'volume'),
        kpi('PRs', f0(w.prs), null, null, 'prs')
      ]),
      P ? h('div', { cls: 'kpi-note' }, [h('span', { cls: 'pip', text: '±' }), 'change vs your last ' + g + ' workout, ',
        h('button', { cls: 'linkish', text: fDateLong(P.d), title: 'Open that workout', onclick: function () { openDetail(P.id, again, 'Back to ' + fDate(w.d)); } })]) : null,
      workoutTakeaway(w, exs)
    ]);
    // summary: the body map beside one row per exercise. Each row opens to show its sets (owner, 20 Dec), in place of
    // the long set table that sat below everything. "Show all sets" opens them all and stays on for the next workout.
    var anyTimed = false, rows = [];
    var keyEl = legend([{ shape: 'sq', color: 'var(--neutral)', label: 'W = warm-up, not counted' },
      'PR: 1RM = est. 1RM · Wt = heaviest weight · Vol = set volume · Best = most reps or longest hold',
      '* = over ' + MAX_RELIABLE_REPS + ' reps, rough estimate']);
    var allBtn = h('button', { cls: 'linkish w-all', type: 'button' });
    var sync = function () {
      var open = rows.filter(function (r) { return r.open; }).length;
      keyEl.hidden = !open;
      allBtn.textContent = open === rows.length ? 'Hide all sets' : 'Show all sets';
      allBtn.setAttribute('aria-expanded', open === rows.length ? 'true' : 'false');
    };
    var list = h('ul', { cls: 'w-exs' }, exs.map(function (o, k) {
      var chips = REC.filter(function (rc) { return o.rec[rc.k]; }).map(function (rc) { return h('span', { cls: rc.pr ? 'pr-tag' : 'top-tag', text: rc.pr ? 'PR' : 'Top', title: rc.name }); });
      // one PR chip per exercise, as the tile counts it
      var prChip = chips.filter(function (c) { return c.className === 'pr-tag'; })[0], topChip = chips.filter(function (c) { return c.className === 'top-tag'; })[0];
      if (prChip) prChip.title = REC.filter(function (rc) { return rc.pr && o.rec[rc.k]; }).map(function (rc) { return rc.name; }).join(', ');
      var chg = o.chgTxt ? h('span', { cls: 'pip' + (o.chg > 0.05 ? ' up' : o.chg < -0.05 ? ' down' : ''), text: o.chgTxt,
        title: (o.se ? 'Est. 1RM' : 'Best set') + ' vs the last time' + (o.prev ? ', ' + fDate(o.prev.d) : '') }) : null;
      var panelId = 'w-sets-' + k, sets = setsTable(o);
      if (sets.timed) anyTimed = true;
      var panel = h('div', { cls: 'w-sets-wrap scroll-x', id: panelId, hidden: true }, sets.table);
      var btn = h('button', { cls: 'w-ex-btn', type: 'button', 'aria-expanded': 'false', 'aria-controls': panelId }, [
        o.ex ? exIcon(o.ex, 32) : h('span'),
        h('span', { cls: 'w-ex-txt' }, [
          h('span', { cls: 'w-ex-name' }, [h('span', { text: o.name }), prChip || null, topChip || null]),
          h('span', { cls: 'w-ex-line' }, [h('span', { text: o.line }), chg])]),
        h('span', { cls: 'w-chev', 'aria-hidden': 'true' })]);
      var row = { open: false, set: function (v) { row.open = v; panel.hidden = !v; btn.setAttribute('aria-expanded', v ? 'true' : 'false'); li.classList.toggle('open', v); } };
      btn.addEventListener('click', function () { row.set(!row.open); if (!row.open) wAllOpen = false; sync(); });
      var li = h('li', { cls: o.timed ? 'timed' : '' }, [btn, panel]);
      rows.push(row);
      return li;
    }));
    if (anyTimed) keyEl.appendChild(h('span', { text: 'Timed sets (cardio, stretching) aren’t in working sets or volume' }));
    allBtn.addEventListener('click', function () { var to = rows.some(function (r) { return !r.open; }); rows.forEach(function (r) { r.set(to); }); wAllOpen = to; sync(); });
    if (wAllOpen) rows.forEach(function (r) { r.set(true); });
    sync();
    var cmpNote = exs.some(function (o) { return o.chgTxt; }) ? h('p', { cls: 'note', text: 'Change: est. 1RM (or best set, for bodyweight moves) against the last time you did the exercise. Tap an exercise to see its sets.' }) : h('p', { cls: 'note', text: 'Tap an exercise to see its sets.' });
    sheet.appendChild(h('div', { cls: 'w-sum' }, [workoutBody(w), h('section', null, [
      h('div', { cls: 'w-ex-hdr' }, [h('h3', { cls: 'ctitle', text: 'Exercises' }), allBtn]), list, keyEl, cmpNote])]));
    append(sheet, flowCompare(w));  // I-134: below the exercise list (owner, 21 Dec)
    ov.appendChild(sheet);
    ov.hidden = false;
    close.focus();
  }
  var wAllOpen = false;  // "Show all sets" carries over to the next workout opened, until a row is closed
  // one exercise's sets as a small table: set, weight, reps, est. 1RM, volume and the records it set
  function setsTable(o) {
    var tb = h('tbody'), setNo = 0, timed = false, ex = o.sets[0];
    // all timed (stretching, cardio): just the set and its time and distance
    var allTimed = o.sets.every(function (st) { return st.kg === null && st.reps === null; });
    o.sets.forEach(function (st) {
      var warm = st.type === 'warmup';
      if (!warm) setNo++;
      var timeBased = st.kg === null && st.reps === null;
      var tags = REC.filter(function (rc) { return st[rc.k] && !warm; }).map(function (rc) { return h('span', { cls: rc.pr ? 'pr-tag' : 'top-tag', text: rc.tag, title: rc.name }); });
      var setCell = warm ? h('span', { cls: 'wu-tag', text: 'W' }) : (st.type === 'dropset' ? setNo + ' D' : st.type === 'failure' ? setNo + ' F' : String(setNo));
      var cells = [h('td', null, setCell)];
      if (timeBased) {
        timed = timed || !warm;
        cells.push(h('td', { colspan: allTimed ? null : '2', cls: allTimed ? null : 'n', text: [st.dist ? fDist(st.dist) : null, st.secs ? fSecs(st.secs) + (st.secs >= 3600 ? '' : ' min') : null].filter(Boolean).join(' · ') || '—' }));
      } else {
        cells.push(h('td', { cls: 'n', text: st.kg === null ? '—' : (st.exType === ASSISTED && st.kg > 0 ? '−' : '') + fKg(st.kg), title: st.exType === ASSISTED && st.kg > 0 ? 'Assistance: the help from the machine or band, not weight lifted' : null }), h('td', { cls: 'n', text: st.reps === null ? '—' : String(st.reps) }));
      }
      // warm-ups: shown, but their e1RM and volume are not counted, so leave those cells empty
      if (allTimed) { tb.appendChild(h('tr', { cls: warm ? 'warm' : '' }, cells)); return; }
      var hiRep = !warm && st.e1rm !== null && st.reps > MAX_RELIABLE_REPS;
      cells.push(h('td', { cls: 'n' + (hiRep ? ' hirep' : ''), text: warm || st.e1rm === null ? '' : fKg(st.e1rm) + (hiRep ? '*' : ''), title: hiRep ? 'Over ' + MAX_RELIABLE_REPS + ' reps: a rough estimate, not used for est. 1RM PRs' : null }),
        h('td', { cls: 'n', text: warm || st.vol === null ? '' : fKg(st.vol) }), h('td', { cls: 'tags' }, tags));
      tb.appendChild(h('tr', { cls: warm ? 'warm' : '' }, cells));
    });
    var sub = NOT_A_MUSCLE.indexOf(ex.muscle) >= 0 && !ex.secondary.length ? null : ex.muscle + (ex.secondary.length ? ' · also ' + ex.secondary.join(', ') : '');
    var table = h('table', { cls: 'data w-sets', 'aria-label': o.name + ' sets' }, [
      sub ? h('caption', { text: sub }) : null,
      h('thead', null, h('tr', null, allTimed ? [h('th', { text: 'Set' }), h('th', { cls: 'w-time', text: o.sets.some(function (st) { return st.dist; }) ? 'Distance · time' : 'Time' })] : [h('th', { text: 'Set' }), h('th', { cls: 'n', text: WU.toUpperCase() }), h('th', { cls: 'n', text: 'Reps' }), h('th', { cls: 'n', text: 'Est. 1RM' }), h('th', { cls: 'n', text: 'Volume' }), h('th', { text: 'Records' })])),
      tb]);
    return { table: table, timed: timed };
  }
  // body map of one workout: working sets per muscle (secondary at ½ when that switch is on)
  function workoutBody(w) {
    var vals = {}, prim = {}, sec = {};
    w.sets.forEach(function (st) {
      if (!st.working || !(st.reps > 0)) return;
      vals[st.muscle] = (vals[st.muscle] || 0) + 1; prim[st.muscle] = (prim[st.muscle] || 0) + 1;
      if (state.secondary) st.secondary.forEach(function (m) { vals[m] = (vals[m] || 0) + SEC_CREDIT; sec[m] = (sec[m] || 0) + SEC_CREDIT; });
    });
    var box = h('div', { cls: 'wbody' });
    box.appendChild(heatLegend('Muscles worked: working sets' + (state.secondary ? ', secondary at ½' : ''), WORKOUT_BINS, 'sets'));
    box.appendChild(bodyPair(vals, WORKOUT_BINS, 260, 'Body map of muscles worked in this workout', function (m) {
      return [m, fSets(vals[m] || 0) + ' working sets', vals[m] ? fSets(prim[m] || 0) + ' as primary' + (sec[m] ? ' + ' + fSets(sec[m]) + ' secondary (½ credit)' : '') : 'Not worked'];
    }));
    var off = offFigure(vals);
    if (off) box.appendChild(h('p', { cls: 'note', text: off }));
    return box;
  }
  // ======================================================================== settings panel
  // The same controls as the welcome screens (js/settings-ui.js, through window.__SETSCAPE__). Changes apply on
  // Save: the target, week start and cardio rule redraw every chart; a new comparison period also moves the
  // range buttons back to it. initial: the values to show (Reset puts the defaults in, unsaved).
  function openSettings(initial) {
    if (!SS) return;
    hideTip();
    if (els.overlay.hidden) lastFocus = document.activeElement;
    var draft = initial || SS.settings;
    var form = SS.settingsForm(draft, ['week', 'period', 'history', 'strength', 'display'], {
      workouts: M.workouts.map(function (w) { return { d: w.d, cardioOnly: w.groups.length === 1 && w.groups[0] === 'Cardio' }; }),
      today: M.today, onChange: function (v) { draft = v; showState(); }, history: rawHistory(), hevy: SS.hevyUnits || null
    });
    // Unsaved changes (owner, 21 Dec): the Save bar stays pinned to the bottom of the screen and says when
    // something has changed, and closing with changes (×, Esc, a click outside) asks first.
    var saved = JSON.stringify(SS.settings), done = false;
    var dirty = function () { return !done && JSON.stringify(draft) !== saved; };
    var save = function () {
      done = true;
      var newPeriod = draft.weeks !== CFG.weeks, newHistory = draft.historyFrom !== CFG.historyFrom, newUnits = draft.units !== CFG.units, newE1rm = draft.e1rm !== CFG.e1rm;
      SS.save(draft);
      applyCfg(draft);
      applyTheme();
      state.ladderGroup = draft.groupLadders !== false;
      if (newHistory || newUnits || newE1rm) {
        // a new start date, unit or est. 1RM formula: build the model again from every row
        M = buildModel(prepRows(RAW));
      }
      if (newHistory) {
        // and drop picks that may now be out of range
        state.exercise = null; state.exFocus = null;
        if (state.preset === 'custom') state.preset = defaultPreset();
      }
      if (newPeriod || !presetById(state.preset)) state.preset = defaultPreset();
      var next = then; then = null; asking = false;
      closeDetail();
      render();
      if (next) next();
    };
    // The bar's status and buttons are made once and updated in place, so focus never drops out of the dialog
    // (code review, 21 Dec). asking: the "save before closing?" question is showing; then: what to do once it is
    // answered (null closes the panel; "Show the welcome again" passes its own step).
    var asking = false, then = null;
    var status = h('span', { cls: 'set-status', 'aria-live': 'polite' });
    var bSave = h('button', { cls: 'primary', type: 'button', text: 'Save', onclick: function () { save(); } });
    var bOut = h('button', { cls: 'outlined', type: 'button', onclick: function () { discard(); } });
    var bKeep = h('button', { cls: 'linkbtn', type: 'button', text: 'Keep editing', hidden: true,
      onclick: function () { asking = false; then = null; showState(); sheet.querySelector('h2').focus(); } });
    var bar = h('div', { cls: 'set-actions set-bar', role: 'group', 'aria-label': 'Save settings' }, [status, bSave, bOut, bKeep]);
    var discard = function () { done = true; asking = false; var next = then; then = null; if (next) next(); else closeDetail(); };
    // ask before closing or leaving with unsaved changes; true when it asked
    var ask = function (next) {
      if (!dirty()) return false;
      then = next || null;
      if (!asking) { asking = true; showState(); bSave.focus(); }
      return true;
    };
    function showState() {
      var d = dirty();
      if (!d) { asking = false; then = null; }
      bar.classList.toggle('dirty', d);
      status.textContent = asking ? (then ? 'Save your changes first?' : 'Save your changes before closing?') : d ? 'Unsaved changes' : 'No changes yet';
      bSave.disabled = !d;
      bOut.textContent = d ? 'Discard' : 'Close';
      bKeep.hidden = !asking;
    }
    var ov = els.overlay;
    ov.textContent = '';
    ov.scrollTop = 0;
    var sheet = h('div', { cls: 'sheet settings-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'set-title' }, [
      h('div', { cls: 'sheet-hdr' }, [h('h2', { id: 'set-title', tabindex: '-1', text: 'Settings' }), h('button', { cls: 'close', 'aria-label': 'Close settings', text: '×', onclick: closeDetail })]),
      // owner (21 Dec): only the options scroll, inside the panel; the title and the Save bar stay put
      h('div', { cls: 'set-scroll' }, [
        form.el,
        h('div', { cls: 'set-more' }, [
          h('button', { cls: 'linkbtn', type: 'button', text: 'Reset to defaults', onclick: function () { var d = SS.defaults(); d.onboarded = true; openSettings(d); } }),
          h('button', { cls: 'linkbtn', type: 'button', text: 'Show the welcome again', onclick: function () { if (!ask(function () { SS.rerunWelcome(); })) SS.rerunWelcome(); } })]),
        h('p', { cls: 'set-note', text: META.demo ? 'Sample data: these settings last until you leave the demo.' : 'Kept in this browser only, never sent anywhere. Signing out clears them.' })]),
      bar
    ]);
    ov.appendChild(sheet);
    ov.hidden = false;
    // closeDetail asks this first; false keeps the sheet open (the question is showing)
    ov._guard = function () { return !sheet.isConnected || !ask(null); };
    showState();
    sheet.querySelector('h2').focus();
  }

  // every workout's day, before any history-from date, for the note under "Count history from"
  function rawHistory() {
    var seen = {}, days = [];
    RAW.forEach(function (r) { if (!seen[r.workout_id]) { seen[r.workout_id] = 1; days.push(dn(String(r.workout_date || r.workout_start_local).slice(0, 10))); } });
    return { days: days, first: days.length ? Math.min.apply(null, days) : null, last: days.length ? Math.max.apply(null, days) : null };
  }

  function closeDetail() {
    if (!els.overlay || els.overlay.hidden) return true;
    if (els.overlay._guard && !els.overlay._guard()) return false;  // Settings with unsaved changes asks first
    els.overlay._guard = null;
    els.overlay.hidden = true;
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) { /* gone */ }
    return true;
  }

  // ======================================================================== boot
  function renderError(msg) {
    root.textContent = '';
    root.appendChild(h('p', { cls: 'error', text: 'Live query unavailable: ' + msg }));
  }
  function boot() {
    if (!root) return;
    document.documentElement.setAttribute('data-theme', state.theme);
    root.appendChild(h('p', { cls: 'loading', text: 'Loading workouts…' }));
    loadRows().then(function (rows) {
      if (!rows.length) throw new Error('the datasource returned no rows');
      RAW = rows;
      M = buildModel(prepRows(RAW));
      buildShell();
      render();
      if (META.demo) showTour(true);
    }).catch(function (err) {
      renderError((err && (err.message || err.errorCode)) || String(err));
    });
  }
  // exposed for local preview checks only
  window.__hevyDebug = { get model() { return M; }, state: state, render: function () { render(); }, openDetail: function (id) { openDetail(id); }, exIcon: function (ex, px) { return exIcon(ex, px); } };
  boot();
})();
