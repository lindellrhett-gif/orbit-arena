// The sandbox: pick a kind, colors or countries, and the knobs that kind has, then play it. Sims can be saved on
// the device (SANDBOX_SLOTS of them, more with Unlimited Slots); Melody Pack tunes show locked until owned.

import { MELODIES } from '../audio/melodies';
import { colorName, countrySearchNames, t } from '../i18n';
import { flagCss } from '../render/flags';
import {
  COLORS, COLOR_NAMES, COUNTRIES, KINDS, type Kind, type MelodyId, type Spec, defaultTitle, isContest,
  shortCountryName, withDefaults,
} from '../sim/spec';
import { type ProductId, has } from './shop';
import { SANDBOX_SLOTS, deleteSim, saveSim, slotLimit, store } from './store';

type NumKey = 'rings' | 'gap_deg' | 'spin' | 'grow' | 'cap' | 'size' | 'gravity';
type Knob = { key: NumKey; label: (k: Kind) => string; min: (k: Kind) => number; max: number; step: number; unit: string; kinds: Kind[] };

const KNOBS: Knob[] = [
  { key: 'rings', label: () => t('knob.rings'), min: () => 1, max: 8, step: 1, unit: '', kinds: ['escape', 'breakout'] },
  { key: 'gap_deg', label: () => t('knob.gap'), min: () => 10, max: 90, step: 1, unit: '°', kinds: ['escape', 'battle', 'breakout'] },
  {
    key: 'spin', label: () => t('knob.spin'), min: () => -180, max: 180, step: 5, unit: '°/s',
    kinds: ['escape', 'battle', 'grow', 'multiply', 'blocks', 'breakout'],
  },
  {
    key: 'grow', label: () => t('knob.grow'), min: (k) => (k === 'grow' ? 0.5 : 0), max: 4, step: 0.1, unit: ' px',
    kinds: ['escape', 'grow'],
  },
  { key: 'cap', label: () => t('knob.cap'), min: () => 20, max: 250, step: 10, unit: 'balls', kinds: ['multiply'] },
  { key: 'size', label: () => t('knob.size'), min: () => 0.6, max: 1.6, step: 0.1, unit: 'x', kinds: [...KINDS] },
  {
    key: 'gravity', label: (k) => (k === 'orbit' ? t('knob.pull') : t('knob.gravity')),
    min: (k) => (k === 'race' || k === 'orbit' ? 0.5 : 0), max: 2, step: 0.1, unit: 'x',
    kinds: ['escape', 'battle', 'grow', 'multiply', 'race', 'orbit', 'breakout'],
  },
];

/** What each kind is, and its name, in the app's language. */
const kindInfo = (k: Kind): string => t(`k.${k}`);
const kindName = (k: Kind): string => t(`kn.${k}`);
/** A knob's value with its unit ("balls" is the one unit that is a word). */
const unit = (u: string): string => (u === 'balls' ? t('unit.balls') : u);

export type BuildResult = { spec: Spec; fit: boolean };

const DEFAULT_COLORS = ['red', 'blue', 'green', 'yellow', 'orange', 'purple'];
const DEFAULT_COUNTRIES = ['us', 'br', 'jp', 'de', 'in', 'mx'];

let draft: Spec = { kind: 'battle', seed: 0, melody: 'canon', colors: [...DEFAULT_COLORS] };
let useCountries = false;
let fit = true;
let query = '';
/** Shown under Save after a save the device refused. */
let saveNote = '';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function fmt(v: number, step: number): string {
  return step < 1 ? v.toFixed(1) : String(Math.round(v));
}

/** A Melody Pack tune only stays in your own sims if you own the pack. A remixed sim (a shared one, or a MELODY
 * PACK preview) can arrive with one; without the pack it switches to a free tune. */
export function ownMelody(melody: MelodyId): MelodyId {
  return MELODIES[melody]?.pack && !has('melodies') ? 'canon' : melody;
}

/** Keeps only the fields the kind uses, so share links and saved sims stay small. */
export function tidySpec(spec: Spec): Spec {
  const out: Spec = { kind: spec.kind, seed: spec.seed, melody: ownMelody(spec.melody) };
  for (const knob of KNOBS) {
    const v = spec[knob.key];
    if (knob.kinds.includes(spec.kind) && v !== undefined) out[knob.key] = v;
  }
  if (isContest(spec.kind)) {
    if (spec.countries?.length) out.countries = [...spec.countries];
    else out.colors = [...(spec.colors?.length ? spec.colors : DEFAULT_COLORS)];
  }
  return out;
}

/** Contestants used most recently in each mode, so switching to a non-contest kind and back keeps them. */
const lastPicked = { colors: [...DEFAULT_COLORS], countries: [...DEFAULT_COUNTRIES] };

/** Each valid contestant once, in order. */
const distinct = (list: readonly string[] | undefined, table: object): string[] =>
  [...new Set(list ?? [])].filter((c) => Object.prototype.hasOwnProperty.call(table, c));

/** Whether a contest has the two different contestants it needs (other kinds always do). */
export function contestReady(spec: Spec, countries = Boolean(spec.countries?.length)): boolean {
  if (!isContest(spec.kind)) return true;
  return countries ? distinct(spec.countries, COUNTRIES).length >= 2 : distinct(spec.colors, COLORS).length >= 2;
}

/**
 * Changes the kind while keeping who plays: a contest gets the contestants last used in the chosen mode (colors or
 * countries), even after a detour through a kind without contestants.
 */
export function switchKind(spec: Spec, kind: Kind, countries: boolean): Spec {
  rememberPicked(spec);
  const next = tidySpec({ ...spec, kind });
  if (isContest(kind)) {
    delete next.colors;
    delete next.countries;
    if (countries) next.countries = [...lastPicked.countries];
    else next.colors = [...lastPicked.colors];
  }
  return next;
}

function rememberPicked(spec: Spec): void {
  const countries = distinct(spec.countries, COUNTRIES);
  const colors = distinct(spec.colors, COLORS);
  if (countries.length >= 2) lastPicked.countries = countries;
  if (colors.length >= 2) lastPicked.colors = colors;
}

/** A draft loaded from a saved sim or a remix: repeated or unknown contestants are dropped, and a list too short to
 * play falls back to the defaults, so the builder never starts from a contest that can't run. */
function cleanDraft(spec: Spec): { spec: Spec; countries: boolean } {
  const out: Spec = { ...spec, melody: ownMelody(spec.melody) };
  if (!isContest(out.kind)) return { spec: out, countries: false };
  const countries = distinct(spec.countries, COUNTRIES);
  const colors = distinct(spec.colors, COLORS);
  delete out.countries;
  delete out.colors;
  if (spec.countries?.length) {
    out.countries = countries.length >= 2 ? countries.slice(0, 12) : [...DEFAULT_COUNTRIES];
    return { spec: out, countries: true };
  }
  out.colors = colors.length >= 2 ? colors.slice(0, 10) : [...DEFAULT_COLORS];
  return { spec: out, countries: false };
}

export function openBuilder(
  root: HTMLElement,
  initial: Spec | null,
  onPlay: (r: BuildResult) => void,
  onClose: () => void,
  onShop: (product: ProductId) => void,
): void {
  if (initial) ({ spec: draft, countries: useCountries } = cleanDraft(initial));
  const render = (): void => {
    root.replaceChildren(header(), kindSection(), contestSection(), knobSection(), melodySection(), actions(), savedSection());
  };

  const header = () => {
    const h = el('div', 'panel-head');
    h.append(el('h2', '', t('b.title')));
    const close = el('button', 'icon', '✕');
    close.setAttribute('aria-label', t('btn.close'));
    close.onclick = onClose;
    h.append(close);
    return h;
  };

  const kindSection = () => {
    const sec = el('section', 'panel-sec');
    sec.append(el('h3', '', t('b.kind')));
    const grid = el('div', 'kinds');
    for (const k of KINDS) {
      const b = el('button', `kind${draft.kind === k ? ' on' : ''}`);
      b.append(el('b', '', kindName(k)), el('span', '', kindInfo(k)));
      b.onclick = () => {
        draft = switchKind(draft, k, useCountries);
        render();
      };
      grid.append(b);
    }
    sec.append(grid);
    return sec;
  };

  const contestSection = () => {
    const sec = el('section', 'panel-sec');
    if (!isContest(draft.kind)) {
      sec.hidden = true;
      return sec;
    }
    const seg = el('div', 'seg');
    for (const [label, flags] of [[t('b.colors'), false], [t('b.countries'), true]] as const) {
      const b = el('button', useCountries === flags ? 'on' : '', label);
      b.onclick = () => {
        if (useCountries === flags) return;
        useCountries = flags;
        draft = switchKind(draft, draft.kind, flags);
        render();
      };
      seg.append(b);
    }
    sec.append(el('h3', '', t('b.who')), seg);
    if (!useCountries) {
      const grid = el('div', 'chips');
      const chosen = draft.colors ?? [];
      for (const c of COLOR_NAMES) {
        const on = chosen.includes(c);
        const b = el('button', `chip-btn${on ? ' on' : ''}`);
        b.style.setProperty('--c', COLORS[c]);
        b.append(el('span', 'dot'), colorName(c));
        b.onclick = () => {
          if (on && chosen.length <= 2) return;
          draft.colors = on ? chosen.filter((x) => x !== c) : [...chosen, c].slice(0, 10);
          render();
        };
        grid.append(b);
      }
      sec.append(grid, el('p', 'hint', t('b.nColors', { n: chosen.length })));
    } else {
      const chosen = draft.countries ?? [];
      const picked = el('div', 'chips');
      for (const code of chosen) {
        const b = el('button', 'chip-btn on');
        const f = el('span', 'flag');
        f.style.cssText = flagCss(code);
        b.append(f, `${shortCountryName(code)} ✕`);
        b.onclick = () => {
          if (chosen.length <= 2) return;
          draft.countries = chosen.filter((x) => x !== code);
          render();
        };
        picked.append(b);
      }
      const search = el('input', 'search');
      search.type = 'search';
      search.placeholder = t('b.search', { n: Object.keys(COUNTRIES).length });
      search.value = query;
      const results = el('div', 'chips results');
      const fill = () => {
        const q = query.trim().toLowerCase();
        const matches = Object.entries(COUNTRIES)
          .filter(([code]) => !chosen.includes(code) && (!q || code === q || countrySearchNames(code).some((n) => n.includes(q))))
          .slice(0, 18);
        results.replaceChildren(
          ...matches.map(([code]) => {
            const b = el('button', 'chip-btn');
            const f = el('span', 'flag');
            f.style.cssText = flagCss(code);
            b.append(f, shortCountryName(code));
            b.disabled = chosen.length >= 12;
            b.onclick = () => {
              draft.countries = [...chosen, code];
              render();
            };
            return b;
          }),
        );
      };
      search.oninput = () => {
        query = search.value;
        fill();
      };
      // On a phone the keyboard covers the lower half: bring the box (and its results under it) up to the top.
      search.onfocus = () => setTimeout(() => search.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300);
      fill();
      const n = chosen.length;
      sec.append(picked, el('p', 'hint', n < 2 ? t(n ? 'b.pickOne' : 'b.pickTwo') : t('b.nCountries', { n })), search, results);
    }
    return sec;
  };

  const knobSection = () => {
    const sec = el('section', 'panel-sec');
    sec.append(el('h3', '', t('b.settings')));
    const d = withDefaults(draft);
    for (const knob of KNOBS) {
      if (!knob.kinds.includes(draft.kind)) continue;
      const row = el('label', 'knob');
      const value = el('output');
      const input = el('input');
      input.type = 'range';
      input.min = String(knob.min(draft.kind));
      input.max = String(knob.max);
      input.step = String(knob.step);
      input.value = String(d[knob.key]);
      value.textContent = `${fmt(Number(input.value), knob.step)}${unit(knob.unit)}`;
      input.oninput = () => {
        const v = Number(input.value);
        draft[knob.key] = v;
        value.textContent = `${fmt(v, knob.step)}${unit(knob.unit)}`;
      };
      const top = el('span', 'knob-top');
      top.append(el('span', '', knob.label(draft.kind)), value);
      row.append(top, input);
      sec.append(row);
    }
    return sec;
  };

  const melodySection = () => {
    const sec = el('section', 'panel-sec');
    sec.append(el('h3', '', t('b.melody')));
    const select = el('select', 'select');
    select.setAttribute('aria-label', t('b.melody'));
    const carols = el('optgroup');
    carols.label = t('b.christmas');
    const pack = el('optgroup');
    pack.label = has('melodies') ? t('b.pack') : `${t('b.pack')} 🔒`;
    for (const [id, m] of Object.entries(MELODIES)) {
      const o = el('option', '', m.pack && !has('melodies') ? `🔒 ${m.name}` : m.name);
      o.value = id;
      o.selected = id === draft.melody;
      (m.pack ? pack : m.carol || id === 'jingle_bells' ? carols : select).append(o);
    }
    select.append(carols, pack);
    select.onchange = () => {
      const id = select.value as MelodyId;
      if (MELODIES[id].pack && !has('melodies')) {
        select.value = draft.melody;
        onShop('melodies');
        return;
      }
      draft.melody = id;
    };
    const fitRow = el('label', 'toggle');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = fit;
    box.onchange = () => (fit = box.checked);
    const [lo, hi] = withDefaults(draft).target_seconds;
    fitRow.append(box, t('b.fit', { lo, hi }));
    sec.append(select, fitRow);
    return sec;
  };

  const actions = () => {
    const row = el('div', 'panel-actions');
    const limit = slotLimit();
    const full = store.sims.length >= limit;
    // A contest needs two different contestants to start; Save and Play wait until there are.
    const ready = contestReady(draft, useCountries);
    const save = el('button', 'btn ghost', limit === SANDBOX_SLOTS || full ? t('b.saveOf', { n: store.sims.length, max: limit }) : t('b.save', { n: store.sims.length }));
    if (full && !has('slots')) {
      save.textContent = t('b.unlockSlots');
      save.onclick = () => onShop('slots');
    } else {
      save.disabled = full || !ready;
      save.onclick = () => {
        const res = saveSim(tidySpec(draft));
        saveNote = res === 'failed' ? t('b.saveFailed') : '';
        render();
      };
    }
    const play = el('button', 'btn primary', t('b.play'));
    play.disabled = !ready;
    play.onclick = () => onPlay({ spec: tidySpec(draft), fit });
    row.append(save, play);
    if (saveNote) {
      const wrap = el('div');
      wrap.append(row, el('p', 'hint', saveNote));
      saveNote = '';
      return wrap;
    }
    if (full && has('slots')) {
      // The ceiling that keeps the save small: say what it is and how to make room.
      const wrap = el('div');
      wrap.append(row, el('p', 'hint', t('b.full', { n: limit })));
      return wrap;
    }
    return row;
  };

  const savedSection = () => {
    const sec = el('section', 'panel-sec');
    if (!store.sims.length) {
      sec.hidden = true;
      return sec;
    }
    sec.append(el('h3', '', t('b.saved')));
    store.sims.forEach((saved) => {
      const row = el('div', 'saved');
      const name = el('button', 'saved-name', `${kindName(saved.spec.kind)} · ${defaultTitle(saved.spec).replace('\n', ' ')}`);
      name.onclick = () => {
        ({ spec: draft, countries: useCountries } = cleanDraft(saved.spec));
        render();
      };
      const del = el('button', 'icon small', '✕');
      del.setAttribute('aria-label', t('b.delete'));
      del.onclick = () => {
        deleteSim(saved.id);
        render();
      };
      row.append(name, del);
      sec.append(row);
    });
    return sec;
  };

  render();
}
