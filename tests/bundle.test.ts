import { describe, expect, it } from 'vitest';
import { bundleSaving, priceValue } from '../src/app/shop';

describe('priceValue', () => {
  it('reads localized prices', () => {
    expect(priceValue('$1.99')).toBe(1.99);
    expect(priceValue('1,99 €')).toBe(1.99);
    expect(priceValue('¥160')).toBe(160);
    expect(priceValue('1.234,50 kr')).toBe(1234.5);
    expect(priceValue('1,234.50')).toBe(1234.5);
    expect(priceValue('₹ 1,234')).toBe(1234);
    expect(priceValue('R$ 9,90')).toBe(9.9);
    expect(priceValue('1 299 ₽')).toBe(1299);
    expect(priceValue('Free')).toBeNull();
  });
});

describe('bundleSaving', () => {
  it('compares Everything with the four extras', () => {
    expect(bundleSaving({ everything: '$3.99', hd: '$1.99', skins: '$1.99', melodies: '$0.99', slots: '$0.99' })).toBe(33);
    expect(bundleSaving({ everything: '4,49 €', hd: '2,29 €', skins: '2,29 €', melodies: '1,19 €', slots: '1,19 €' })).toBe(35);
  });
  it('says nothing without every price or a real saving', () => {
    expect(bundleSaving({ everything: '$3.99', hd: '$1.99' })).toBeNull();
    expect(bundleSaving({ everything: '$5.99', hd: '$1.99', skins: '$1.99', melodies: '$0.99', slots: '$0.99' })).toBeNull();
  });
});
