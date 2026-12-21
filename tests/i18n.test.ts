import { afterEach, describe, expect, it } from 'vitest';
import { dayShareText } from '../src/app/dailyShare';
import { challengeLine, pickOptions } from '../src/app/feed';
import { KEYS, LANGS, colorName, countryName, countrySearchNames, detectLang, setLang, t } from '../src/i18n';
import { dryRun } from '../src/sim/sim';
import { contestants, defaultTitle } from '../src/sim/spec';

describe('in-app languages', () => {
  afterEach(() => setLang('en'));

  it('is English in Node and with no match', () => {
    expect(detectLang()).toBe('en');
    expect(t('p.color')).toBe('Pick a color');
  });

  it('fills placeholders and falls back to English for missing keys', () => {
    setLang('ja');
    expect(t('h.wins', { name: '日本' })).toBe('日本の勝ち！');
    expect(t('x.byApple')).toBe('Apple');
    setLang('es');
    expect(t('title.battleColors', { n: 4 })).toBe('4 colores. 1 ganador.');
  });

  it('every translation keeps the same placeholders as English', () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const l of LANGS) {
      for (const k of KEYS) {
        setLang('en');
        const want = holes(t(k));
        setLang(l);
        expect(holes(t(k)), `${l} ${k}`).toEqual(want);
      }
    }
  });

  it('keeps every sim title inside the frame', () => {
    // The renderer draws up to two lines, at 74 px, or 60 px when a line is over 22 characters (Renderer.drawTitle).
    // Full-width characters are as wide as the font size; the others average about half.
    for (const l of LANGS) {
      setLang(l);
      for (const k of KEYS.filter((k) => k.startsWith('title.'))) {
        const lines = t(k, { n: 12 }).split('\n');
        expect(lines.length, `${l} ${k}`).toBeLessThanOrEqual(2);
        const size = lines.some((s) => s.length > 22) ? 60 : 74;
        for (const s of lines) {
          const width = [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0x2fff ? size : size / 2), 0);
          expect(width, `${l} ${k}: ${s}`).toBeLessThanOrEqual(1080);
        }
      }
    }
  });

  it('names countries and colors in the language', () => {
    expect(countryName('us')).toBe('USA');
    setLang('ja');
    expect(countryName('us')).toBe('アメリカ');
    expect(countryName('jp')).toBe('日本');
    expect(countryName('gb-sct')).toBe('スコットランド');
    expect(colorName('red')).toBe('赤');
    expect(countrySearchNames('jp')).toEqual(expect.arrayContaining(['japan', '日本']));
    setLang('pt');
    expect(countryName('de')).toBe('Alemanha');
    expect(contestants({ kind: 'battle', seed: 1, melody: 'fur_elise', countries: ['de'] })[0].name).toBe('ALEMANHA');
  });

  it('translates the sim text players see', () => {
    setLang('es');
    const sim = dryRun({ kind: 'escape', seed: 7, melody: 'fur_elise', rings: 1 });
    expect(defaultTitle(sim.spec)).toBe('¿Escapará la bola?');
    expect(['¡ESCAPÓ!', '¡ATRAPADA!']).toContain(sim.result!.headline);
    expect(pickOptions(sim)[0].label).toMatch(/^MENOS DE /);
    expect(challengeLine({ key: 'red', label: 'ROJO' }, 'red', 'red')).toBe('Los dos acertaron 🤝');
    setLang('ja');
    expect(dayShareText('2026-12-05', { played: 3, called: 2, points: 50, marks: 'cxc' }, 1)).toContain('12月5日');
  });
});
