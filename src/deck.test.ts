import { describe, expect, it, vi } from 'vitest';
import { DECK, getSavedName, label, navigate, saveName } from './deck';

describe('DECK', () => {
  it('is the Fibonacci deck plus ? and coffee', () => {
    expect(DECK).toEqual(['0', '1', '2', '3', '5', '8', '13', '21', '?', 'coffee']);
  });

  it('only uses values the database rules accept', () => {
    // Mirrors the regex in database.rules.json (votes/$tid/$uid .validate).
    for (const v of DECK) expect(v).toMatch(/^(0|1|2|3|5|8|13|21|\?|coffee)$/);
  });
});

describe('label', () => {
  it('shows coffee as an emoji', () => {
    expect(label('coffee')).toBe('☕');
  });

  it('shows every other card as-is', () => {
    expect(label('13')).toBe('13');
    expect(label('?')).toBe('?');
  });
});

describe('saved name', () => {
  it('round-trips through localStorage', () => {
    saveName('Ana');
    expect(getSavedName()).toBe('Ana');
  });

  it('is empty when nothing was saved', () => {
    expect(getSavedName()).toBe('');
  });

  it('does not crash when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => saveName('Ana')).not.toThrow();
    expect(getSavedName()).toBe('');
  });
});

describe('navigate', () => {
  it('changes the URL and tells the app', () => {
    const onPop = vi.fn();
    addEventListener('popstate', onPop);
    navigate('/r/abc23xyz');
    removeEventListener('popstate', onPop);
    expect(location.pathname).toBe('/r/abc23xyz');
    expect(onPop).toHaveBeenCalledOnce();
    history.replaceState(null, '', '/');
  });
});
