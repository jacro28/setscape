// SetScape landing page (#landing in index.html): the ridgeline behind the hero, the five-views tabs, the sample
// lifters dialog and the theme button. js/setscape.js decides whether the landing page shows; this only draws it.
// No data and no requests: the screenshots are static files of the demo's fictional lifter.
import { DEMO_PERSONAS, demoHref } from './demo.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- ridgeline: one thin bar per "set"
// A fixed pseudo-random walk, so it looks the same on every visit. The tallest bar is peach, like the mark's top plate.
function ridge() {
  const svg = $('lp-ridge');
  const W = 1200, H = 260, N = 120, gap = 2, bw = W / N - gap;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const hs = [];
  for (let i = 0; i < N; i++) {
    const x = i / (N - 1);
    // two broad rises and a slow climb, with set-to-set noise on top
    const base = 0.28 + 0.38 * x + 0.16 * Math.sin(x * 7.2 + 0.6) + 0.1 * Math.sin(x * 17 + 2);
    hs.push(Math.max(0.06, Math.min(1, base + (rnd() - 0.5) * 0.16)));
  }
  const top = hs.indexOf(Math.max(...hs));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = hs.map((h, i) => {
    const bh = h * H;
    return `<rect class="${i === top ? 'pk' : ''}" x="${(i * (bw + gap)).toFixed(1)}" y="${(H - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(3, bw / 2).toFixed(1)}" style="--d:${(i * 9)}ms"/>`;
  }).join('');
}

// ---------------------------------------------------------------- five views
const VIEWS = {
  strength: {
    title: 'Am I getting <em>stronger</em>?',
    points: [
      'An exercise ladder: every lift’s estimated 1RM trend, top weight and all-time best in one row.',
      'PRs marked where they happened, and how far each lift has moved since the start of the range.',
      'Open any exercise for its full history, every PR and every session.',
    ],
    alt: 'The Strength view: an exercise ladder grouped into Push and Pull, each row with its estimated 1RM, a trend line with PRs marked, top weight and all-time best. Sample data from a fictional lifter.',
  },
  consistency: {
    title: 'Am I <em>consistent</em>?',
    points: [
      'Weeks on target against a goal you set, with your current and longest streaks.',
      'A calendar of training days, shaded by how many sets you did.',
      'When you train: the time of day and the days of the week you actually show up.',
    ],
    alt: 'The Consistency view: 23 of 26 weeks on target, a 19-week streak, a calendar of training days and a bar chart of workouts per week against the target. Sample data from a fictional lifter.',
  },
  balance: {
    title: 'Is my training <em>balanced</em>?',
    points: [
      'How your sets split across push, pull and legs, and how that has shifted month by month.',
      'A body map of where your sets landed, muscle group by muscle group.',
      'A nudge when a muscle group has gone quiet for too long.',
    ],
    alt: 'The Balance view: sets by workout focus, a body map of where the sets landed, and sets by muscle group over time. Sample data from a fictional lifter.',
  },
  effort: {
    title: 'How hard am I <em>working</em>?',
    points: [
      'Volume per workout by focus, and whether your weekly load is rising.',
      'Weekly cardio, stacked by activity.',
      'Rest: minutes per working set, so you can see if sessions are getting looser or tighter.',
    ],
    alt: 'The Effort view: volume per workout by focus over time and weekly training load. Sample data from a fictional lifter.',
  },
  flow: {
    title: 'Do I train in a set <em>order</em>?',
    points: [
      'The order you do your exercises in, step by step, for each kind of workout: push, pull, legs.',
      'Your usual route highlighted. Tap an exercise to trace the workouts it was part of.',
      'Where each exercise usually sits, and how any workout’s order compares with your usual one.',
    ],
    alt: 'The Flow view: a chart of exercise order across a fictional lifter’s Push workouts, step by step, with the usual route highlighted, and where each exercise usually sits. Sample data from a fictional lifter.',
  },
};

function pick(tab, focus) {
  const key = tab.dataset.view, v = VIEWS[key];
  for (const t of document.querySelectorAll('.lp-tabs [role=tab]')) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  }
  $('p-views').setAttribute('aria-labelledby', tab.id);
  $('v-title').innerHTML = v.title;
  $('v-points').innerHTML = v.points.map(p => `<li>${p}</li>`).join('');
  for (const th of ['light', 'dark']) {
    const img = $('v-img-' + th);
    img.src = `brand/shots/${key}-${th}.jpg`;
    $('v-src-' + th).srcset = `brand/shots/${key}-phone-${th}.jpg`;
    img.alt = v.alt;
  }
  const shot = document.querySelector('.lp-view-shot');
  if (!reduced) { shot.classList.remove('swap'); void shot.offsetWidth; shot.classList.add('swap'); }
  if (focus) tab.focus();
}

function tabs() {
  const list = [...document.querySelectorAll('.lp-tabs [role=tab]')];
  list.forEach((t, i) => {
    t.addEventListener('click', () => pick(t));
    t.addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); pick(list[(i + d + list.length) % list.length], true); }
      else if (e.key === 'Home') { e.preventDefault(); pick(list[0], true); }
      else if (e.key === 'End') { e.preventDefault(); pick(list[list.length - 1], true); }
    });
  });
  pick(list[0]);
  // warm the other screenshots once the page has settled, so switching tabs doesn't flash
  addEventListener('load', () => setTimeout(() => {
    if ($('landing').hidden) return;
    const th = document.documentElement.getAttribute('data-theme') || 'light';
    const sfx = matchMedia('(max-width: 600px)').matches ? '-phone' : '';
    for (const k of Object.keys(VIEWS)) new Image().src = `brand/shots/${k}${sfx}-${th}.jpg`;
  }, 800));
}

// ---------------------------------------------------------------- reveal on scroll
function reveal() {
  const els = document.querySelectorAll('.lp-views, .lp-steps li, .lp-card, .lp-connect-inner');
  if (reduced || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
  els.forEach(el => { el.classList.add('rv'); io.observe(el); });
}

// ---------------------------------------------------------------- sample lifters
// Every "Try it with sample data" opens one dialog of the fictional lifters; each card opens that lifter's demo.
// The same names, labels and blurbs as the app's own "Sample data" menu (demo.js).
function samplePicker() {
  const dlg = $('lp-sample'), list = $('lp-personas');
  for (const p of DEMO_PERSONAS) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'lp-persona';
    a.href = demoHref(p.key);
    const av = document.createElement('span');
    av.className = 'av';
    av.setAttribute('aria-hidden', 'true');
    av.textContent = p.name[0];
    const txt = document.createElement('span');
    txt.className = 'txt';
    const who = document.createElement('strong');
    who.textContent = p.name;
    const label = document.createElement('span');
    label.className = 'p-label';
    label.textContent = p.label;
    const about = document.createElement('span');
    about.className = 'p-about';
    about.textContent = p.about;
    txt.append(who, label, about);
    const go = document.createElement('span');
    go.className = 'go';
    go.setAttribute('aria-hidden', 'true');
    a.append(av, txt, go);
    li.append(a);
    list.append(li);
  }
  let opener = null;
  for (const link of document.querySelectorAll('.lp-try')) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', ev => {
      if (typeof dlg.showModal !== 'function') return;   // very old browser: the link opens Alex's year
      ev.preventDefault();
      opener = link;
      dlg.showModal();
      list.querySelector('a').focus();
    });
  }
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  // a click on the dimmed page around the dialog closes it
  dlg.addEventListener('click', ev => { if (ev.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { if (opener) opener.focus(); });
}

// ---------------------------------------------------------------- theme button
// This tab only: a signed-out visit clears saved settings (compliance.md §9), so there is nowhere to keep it.
$('lp-theme').addEventListener('click', () => {
  const de = document.documentElement;
  de.setAttribute('data-theme', de.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
});

ridge();
tabs();
samplePicker();
reveal();
