import { describe, expect, it, vi } from 'vitest';

vi.mock('../../i18n', () => ({ t: (_key: string, p?: Record<string, unknown>) => `${String(p?.amount)} coins` }));

import { coinsText, fillTemplate } from './lineTemplate';

describe('fillTemplate', () => {
  it('fills every marker with words so the bubble never shows a raw <N/>', () => {
    const out = fillTemplate('Your best crop is a <0/> worth <1/>.', ['Moon Celestial', coinsText(1_234_000)]);
    expect(out).toEqual({ message: 'Your best crop is a Moon Celestial worth 1.23M coins.' });
    expect(out?.message).not.toMatch(/<\d+\/>/);
  });
  it('never carries tags, which game 2375 drops before drawing', () => {
    expect(fillTemplate('Crops can turn <0/>.', ['Frozen'])).not.toHaveProperty('tags');
  });
  it('says nothing when a slot has no name rather than showing an id', () => {
    expect(fillTemplate('<0/> restocks soon.', [null])).toBeNull();
    expect(fillTemplate('A <0/> b <1/>.', ['x'])).toBeNull();
  });
  it('passes a line without markers through and tidies spacing', () => {
    expect(fillTemplate('Your bag is  full .', [])).toEqual({ message: 'Your bag is full.' });
  });
});
