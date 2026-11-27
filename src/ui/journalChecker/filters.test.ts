import { describe, expect, it, vi } from 'vitest';

vi.mock('../../features/journal/unlogged', () => ({ resolveVariantKey: (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '') }));
vi.mock('../../utils/game/catalogHelpers', () => ({ getPetSafe: () => null, getPlantSafe: () => null }));
vi.mock('../components', () => ({ createSearchInput: () => ({}), createSelect: () => ({}) }));
vi.mock('../../i18n', () => ({ t: (k: string) => k }));

const { filterJournalEntries } = await import('./filters');

const entries = [
  { species: 'Carrot', variants: [{ variant: 'Normal', collected: true }, { variant: 'Gold', collected: false }] },
  { species: 'DawnCelestial', variants: [{ variant: 'Normal', collected: false }, { variant: 'Gold', collected: true }] },
  { species: 'Starweaver', variants: [{ variant: 'Max Weight', collected: false }] },
];
const names = (_kind: 'produce' | 'pets', species: string) => (species === 'DawnCelestial' ? 'Dawnbinder' : species);

describe('filterJournalEntries (DAT-1.4)', () => {
  it('matches the species id or its game name, case-insensitive', () => {
    expect(filterJournalEntries(entries, { query: 'car', variant: '' }, 'produce', names).map((e) => e.species)).toEqual(['Carrot']);
    expect(filterJournalEntries(entries, { query: 'BINDER', variant: '' }, 'produce', names).map((e) => e.species)).toEqual(['DawnCelestial']);
  });

  it('keeps only species missing the chosen variant, and ANDs with search', () => {
    expect(filterJournalEntries(entries, { query: '', variant: 'Gold' }, 'produce', names).map((e) => e.species)).toEqual(['Carrot']);
    expect(filterJournalEntries(entries, { query: '', variant: 'Max Weight' }, 'produce', names).map((e) => e.species)).toEqual(['Starweaver']);
    expect(filterJournalEntries(entries, { query: 'dawn', variant: 'Gold' }, 'produce', names)).toEqual([]);
  });

  it('passes everything through with no filters', () => {
    expect(filterJournalEntries(entries, { query: '  ', variant: '' }, 'pets', names)).toHaveLength(3);
  });
});
