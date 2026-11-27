// What the Camera could log right now, mirroring the game's own rule (beta pr-4669
// common/games/Quinoa/systems/journal/photoSubjects.ts:236-364, utils/journal.ts:48-97).
// Live shape read 2026-11-23: plant slots {species,startTime,endTime,size,mutations,slotId}, size max 100,
// journal pages {variantsLogged[{variant}], abilitiesLogged[{ability}]}. Variant ids compare raw, as the server does.

import { areCatalogsReady, getPetMaxScale } from '../../catalogs/gameCatalogs';
import { isGameStateReady, readSync, subscribe } from '../../core/gameState';
import type { LogItemTarget } from '../../websocket/validation';
import { MAX_CROP_SIZE, MAX_WEIGHT_VARIANT } from '../garden/cropMaxSize';
import { NORMAL_VARIANT } from './unlogged';

export type JournalSubjectKind =
  | 'growSlot' | 'displayedCrop' | 'placedPet' | 'hutchPet' | 'troughCrop' | 'bagItem' | 'pottedCrop';

export interface JournalSubject {
  kind: JournalSubjectKind;
  target: LogItemTarget;
  journalType: 'produce' | 'pets';
  species: string;
  mutations: string[];
  /** Variants logging it now would add (mutation ids, `Normal`, `Max Weight`). */
  newVariants: string[];
  /** Pets only: abilities not yet on the species page. */
  newAbilities?: string[];
  /** Crops still growing: a subject once `ripeAtMs <= now` (the game's rule too). */
  ripeAtMs?: number;
}

type Rec = Record<string, unknown>;
const asRecord = (v: unknown): Rec | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Rec : null);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => asArray(v).filter((x): x is string => typeof x === 'string');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function isJournalSubjectRipe(subject: JournalSubject, nowMs: number): boolean {
  return subject.ripeAtMs === undefined || subject.ripeAtMs <= nowMs;
}

function newVariantsFor(mutations: string[], isAtMax: boolean, logged: readonly string[]): string[] {
  const out = mutations.filter((m) => !logged.includes(m));
  if (mutations.length === 0 && !logged.includes(NORMAL_VARIANT)) out.push(NORMAL_VARIANT);
  if (isAtMax && !logged.includes(MAX_WEIGHT_VARIANT)) out.push(MAX_WEIGHT_VARIANT);
  return out;
}

function loggedLookup(journal: Rec | null, section: 'produce' | 'pets', field: 'variantsLogged' | 'abilitiesLogged', key: 'variant' | 'ability') {
  const memo = new Map<string, string[]>();
  return (species: string): string[] => {
    let logged = memo.get(species);
    if (!logged) {
      const page = asRecord(asRecord(journal?.[section])?.[species]);
      logged = asArray(page?.[field]).map((e) => asRecord(e)?.[key]).filter((x): x is string => typeof x === 'string');
      memo.set(species, logged);
    }
    return logged;
  };
}

type CropFields = Pick<JournalSubject, 'journalType' | 'species' | 'mutations' | 'newVariants'>;
type PetFields = CropFields & { newAbilities?: string[] };

/**
 * Every subject with something to add, each with its `LogItem` address. Unripe crops are listed with
 * `ripeAtMs`, as the game does. Hutch pets need a placed Pet Hutch, trough crops a placed Feeding Trough.
 */
export function listJournalSubjects(
  data: unknown,
  petMaxScale: (species: string) => number | null = getPetMaxScale,
): JournalSubject[] {
  const root = asRecord(data);
  if (!root) return [];
  const journal = asRecord(root.journal);
  const cropLogged = loggedLookup(journal, 'produce', 'variantsLogged', 'variant');
  const petLogged = loggedLookup(journal, 'pets', 'variantsLogged', 'variant');
  const petAbilities = loggedLookup(journal, 'pets', 'abilitiesLogged', 'ability');

  const crop = (raw: unknown): CropFields | null => {
    const c = asRecord(raw);
    const species = typeof c?.species === 'string' ? c.species : null;
    if (!c || !species) return null;
    const mutations = strings(c.mutations);
    const newVariants = newVariantsFor(mutations, (num(c.size) ?? 0) >= MAX_CROP_SIZE, cropLogged(species));
    return newVariants.length > 0 ? { journalType: 'produce', species, mutations, newVariants } : null;
  };
  const pet = (raw: unknown): PetFields | null => {
    const p = asRecord(raw);
    const species = typeof p?.petSpecies === 'string' ? p.petSpecies : null;
    if (!p || !species) return null;
    const mutations = strings(p.mutations);
    const maxScale = petMaxScale(species);
    const isAtMax = maxScale !== null && (num(p.targetScale) ?? 0) >= maxScale;
    const newVariants = newVariantsFor(mutations, isAtMax, petLogged(species));
    const loggedAbilities = petAbilities(species);
    const newAbilities = [...new Set(strings(p.abilities).filter((a) => !loggedAbilities.includes(a)))];
    if (newVariants.length === 0 && newAbilities.length === 0) return null;
    return { journalType: 'pets', species, mutations, newVariants, ...(newAbilities.length > 0 && { newAbilities }) };
  };

  const garden = asRecord(root.garden);
  // literal-list-justified: the two garden surfaces and their wire tileType names (beta utils/placedDecor.ts:15-27).
  const surfaces = [['Dirt', asRecord(garden?.tileObjects)], ['Boardwalk', asRecord(garden?.boardwalkTileObjects)]] as const;
  const placedDecor = (decorId: string): boolean =>
    surfaces.some(([, objects]) => Object.values(objects ?? {}).some((o) => asRecord(o)?.objectType === 'decor' && asRecord(o)?.decorId === decorId));

  const subjects: JournalSubject[] = [];
  for (const [index, raw] of Object.entries(asRecord(garden?.tileObjects) ?? {})) {
    const object = asRecord(raw);
    if (object?.objectType !== 'plant') continue;
    for (const slotRaw of asArray(object.slots)) {
      const slot = asRecord(slotRaw);
      const fields = crop(slot);
      const slotsIndex = num(slot?.slotId);
      if (!fields || slotsIndex === null) continue;
      subjects.push({ kind: 'growSlot', target: { kind: 'growSlot', slot: Number(index), slotsIndex }, ripeAtMs: num(slot?.endTime) ?? 0, ...fields });
    }
  }

  for (const [tileType, objects] of surfaces) {
    for (const [index, raw] of Object.entries(objects ?? {})) {
      const object = asRecord(raw);
      const mounted = asRecord(object?.mountedCrop);
      if (object?.objectType !== 'decor' || !mounted || typeof mounted.id !== 'string') continue;
      const fields = crop(mounted);
      if (!fields) continue;
      subjects.push({ kind: 'displayedCrop', target: { kind: 'displayedCrop', tileType, localTileIndex: Number(index), cropId: mounted.id }, ...fields });
    }
  }

  for (const raw of asArray(root.petSlots)) {
    const id = asRecord(raw)?.id;
    const fields = pet(raw);
    if (fields && typeof id === 'string') subjects.push({ kind: 'placedPet', target: { kind: 'petSlot', petId: id }, ...fields });
  }

  const inventory = asRecord(root.inventory);
  const storages = asArray(inventory?.storages).map(asRecord);
  // The server resolves Hutch residents through the first Hutch storage, only while a Hutch is placed.
  const hutch = storages.find((s) => s?.decorId === 'PetHutch');
  if (hutch && placedDecor('PetHutch')) {
    for (const raw of asArray(hutch.items)) {
      const item = asRecord(raw);
      const fields = item?.itemType === 'Pet' ? pet(item) : null;
      if (fields && typeof item?.id === 'string') subjects.push({ kind: 'hutchPet', target: { kind: 'inventoryItem', itemId: item.id }, ...fields });
    }
  }
  if (placedDecor('FeedingTrough')) {
    for (const storage of storages) {
      if (storage?.decorId !== 'FeedingTrough') continue;
      for (const raw of asArray(storage.items)) {
        const item = asRecord(raw);
        const fields = item?.itemType === 'Produce' ? crop(item) : null;
        if (fields && typeof item?.id === 'string') subjects.push({ kind: 'troughCrop', target: { kind: 'inventoryItem', itemId: item.id }, ...fields });
      }
    }
  }

  for (const raw of asArray(inventory?.items)) {
    const item = asRecord(raw);
    if (!item || typeof item.id !== 'string') continue;
    const itemId = item.id;
    if (item.itemType === 'Produce' || item.itemType === 'Pet') {
      const fields = item.itemType === 'Produce' ? crop(item) : pet(item);
      if (fields) subjects.push({ kind: 'bagItem', target: { kind: 'inventoryItem', itemId }, ...fields });
    } else if (item.itemType === 'Plant') {
      for (const slotRaw of asArray(item.slots)) {
        const slot = asRecord(slotRaw);
        const fields = crop(slot);
        const slotId = num(slot?.slotId);
        if (!fields || slotId === null) continue;
        subjects.push({ kind: 'pottedCrop', target: { kind: 'pottedCrop', itemId, slotId }, ripeAtMs: num(slot?.endTime) ?? 0, ...fields });
      }
    }
  }
  return subjects;
}

const listeners = new Set<() => void>();
let unsubscribe: (() => void) | null = null;
let latest: unknown = null;
let cache: { data: unknown; catalogs: boolean; subjects: JournalSubject[] } | null = null;

/** Current subjects; recomputed only when the slot data or catalog readiness changed. */
export function getJournalSubjects(): JournalSubject[] {
  const data = unsubscribe ? latest : (isGameStateReady() ? readSync('myData') : null);
  const catalogs = areCatalogsReady();
  if (!cache || cache.data !== data || cache.catalogs !== catalogs) cache = { data, catalogs, subjects: listJournalSubjects(data) };
  return cache.subjects;
}

/** Subscribes to `myData` while anyone listens; listeners re-read `getJournalSubjects()`. */
export function onJournalSubjectsChange(cb: () => void): () => void {
  listeners.add(cb);
  if (!unsubscribe && isGameStateReady()) {
    latest = readSync('myData');
    unsubscribe = subscribe('myData', (value) => {
      latest = value;
      for (const listener of [...listeners]) {
        try { listener(); } catch { /* a listener's failure must not stop the others */ }
      }
    });
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size > 0 || !unsubscribe) return;
    unsubscribe();
    unsubscribe = null;
    latest = null;
    cache = null;
  };
}
