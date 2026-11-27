import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));

vi.mock('../diagnostics/logger', () => ({
  createNamedLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() }),
}));
vi.mock('./commandSequencer', () => ({
  isCommandSequencerActive: () => true,
  isEnvelopeEnabled: () => true,
  trackCommandRequest: () => new Promise(() => undefined),
  cancelCommandRequest: () => undefined,
}));

import { sendRoomAction } from './api';
import { addSendGuard, removeSendGuardByName } from './sendGuard';

type FakeRoom = {
  isCommandSessionReady: boolean;
  open: boolean;
  sent: unknown[];
  sendMessage: (p: unknown) => void;
  trySendMessageNow: (p: unknown) => boolean;
};

const host = globalThis as unknown as { MagicCircle_RoomConnection?: FakeRoom };
const greet = { position: { x: 1, y: 1 } };
const purchase = { shop: 'seed', viewMode: 'list', item: { itemType: 'Seed', species: 'X' }, quantity: 1 };
let room: FakeRoom;

function fakeRoom(): FakeRoom {
  const r: FakeRoom = {
    isCommandSessionReady: true,
    open: true,
    sent: [],
    sendMessage: (p) => { if (r.open) r.sent.push(p); },
    trySendMessageNow: (p) => { if (!r.open) return false; r.sent.push(p); return true; },
  };
  return r;
}

const ws001Calls = (): unknown[][] => warn.mock.calls.filter((c) => c[0] === 'QPM-WS-001');

beforeEach(() => {
  warn.mockClear();
  room = fakeRoom();
  host.MagicCircle_RoomConnection = room;
});

afterEach(() => {
  removeSendGuardByName('test');
  delete host.MagicCircle_RoomConnection;
});

describe('sendRoomAction with a send guard installed', () => {
  it('a guard refusal of an envelope send is not reported as a lost connection (QPM-WS-001)', () => {
    addSendGuard('test', (type) => (type === 'PurchaseShopItem' ? { allow: false, reason: 'not-allowlisted' } : { allow: true }));
    const result = sendRoomAction('PurchaseShopItem', purchase, { skipThrottle: true });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('guard_blocked');
    expect(ws001Calls()).toEqual([]);
    expect(room.sent).toEqual([]);
  });

  it('a guard refusal of a legacy send is not reported as sent', () => {
    addSendGuard('test', (type) => (type === 'RequestPetGreet' ? { allow: false, reason: 'test' } : { allow: true }));
    const result = sendRoomAction('RequestPetGreet', greet, { skipThrottle: true });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('guard_blocked');
    expect(room.sent).toEqual([]);
  });

  it('a send the guard allows on a closed socket is still no_connection', () => {
    addSendGuard('test', () => ({ allow: true }));
    room.open = false;
    const result = sendRoomAction('PurchaseShopItem', purchase, { skipThrottle: true });
    expect(result).toEqual({ ok: false, reason: 'no_connection' });
    expect(ws001Calls()).toEqual([['QPM-WS-001', { type: 'PurchaseShopItem', reason: 'no_connection' }]]);
  });

  it('a refusal does not leak into the next allowed send', () => {
    addSendGuard('test', (type) => (type === 'PurchaseShopItem' ? { allow: false, reason: 'x' } : { allow: true }));
    sendRoomAction('PurchaseShopItem', purchase, { skipThrottle: true });
    const next = sendRoomAction('RequestPetGreet', greet, { skipThrottle: true });
    expect(next).toEqual({ ok: true, transport: 'legacy' });
  });
});

describe('SetGrowSlotLock', () => {
  it('rejects payloads off the wire schema', () => {
    for (const bad of [
      { slot: 1, growSlotId: 0 },
      { slot: -1, growSlotId: 0, locked: true },
      { slot: 1.5, growSlotId: 0, locked: true },
      { slot: 1, growSlotId: '0', locked: true },
      { slot: 1, growSlotId: 0, locked: 'yes' },
    ]) {
      expect(sendRoomAction('SetGrowSlotLock', bad, { skipThrottle: true })).toEqual({ ok: false, reason: 'invalid_payload' });
    }
    expect(room.sent).toEqual([]);
  });

  it('sends a valid lock as an envelope; the throttle is per tile and grow slot', () => {
    const first = sendRoomAction('SetGrowSlotLock', { slot: 41, growSlotId: 0, locked: true });
    expect(first.ok && first.transport).toBe('envelope');
    expect(sendRoomAction('SetGrowSlotLock', { slot: 41, growSlotId: 1, locked: true }).ok).toBe(true);
    expect(sendRoomAction('SetGrowSlotLock', { slot: 42, growSlotId: 0, locked: true }).ok).toBe(true);
    expect(sendRoomAction('SetGrowSlotLock', { slot: 41, growSlotId: 0, locked: false })).toEqual({ ok: false, reason: 'throttled' });
  });
});

describe('Wish', () => {
  it('refuses a Wish that names no item', () => {
    for (const bad of [{}, { itemId: '' }, { itemId: '   ' }, { itemId: 7 }]) {
      expect(sendRoomAction('Wish', bad, { skipThrottle: true })).toEqual({ ok: false, reason: 'invalid_payload' });
    }
    expect(room.sent).toEqual([]);
  });

  it('sends a seed Wish as an envelope; the throttle is per species', () => {
    const first = sendRoomAction('Wish', { itemId: 'Carrot' });
    expect(first.ok && first.transport).toBe('envelope');
    expect(sendRoomAction('Wish', { itemId: 'Tomato' }).ok).toBe(true);
    expect(sendRoomAction('Wish', { itemId: 'Carrot' })).toEqual({ ok: false, reason: 'throttled' });
    expect(room.sent).toHaveLength(2);
  });
});

describe('LogItem', () => {
  const targets = [
    { kind: 'growSlot', slot: 12, slotsIndex: 0 },
    { kind: 'petSlot', petId: 'pet-1' },
    { kind: 'inventoryItem', itemId: 'crop-1' },
    { kind: 'displayedCrop', tileType: 'Boardwalk', localTileIndex: 3, cropId: 'crop-2' },
    { kind: 'pottedCrop', itemId: 'pot-1', slotId: 1 },
  ];

  it('sends each of the five target kinds as an envelope', () => {
    for (const target of targets) {
      const sent = sendRoomAction('LogItem', { target }, { skipThrottle: true });
      expect(sent.ok && sent.transport).toBe('envelope');
    }
    expect(room.sent).toHaveLength(5);
  });

  it('refuses half-shapes and unknown kinds', () => {
    for (const bad of [
      {},
      { target: null },
      { target: { kind: 'growSlot', slot: 12 } },
      { target: { kind: 'growSlot', slot: -1, slotsIndex: 0 } },
      { target: { kind: 'petSlot', itemId: 'pet-1' } },
      { target: { kind: 'displayedCrop', tileType: 'Dirt', localTileIndex: 3 } },
      { target: { kind: 'pottedCrop', itemId: 'pot-1', slotId: 1.5 } },
      { target: { kind: 'hand', itemId: 'x' } },
      { itemId: 'crop-1' },
    ]) {
      expect(sendRoomAction('LogItem', bad, { skipThrottle: true })).toEqual({ ok: false, reason: 'invalid_payload' });
    }
    expect(room.sent).toEqual([]);
  });

  it('throttles per subject, not per type', () => {
    expect(sendRoomAction('LogItem', { target: { kind: 'petSlot', petId: 'a' } }).ok).toBe(true);
    expect(sendRoomAction('LogItem', { target: { kind: 'petSlot', petId: 'b' } }).ok).toBe(true);
    expect(sendRoomAction('LogItem', { target: { kind: 'petSlot', petId: 'a' } })).toEqual({ ok: false, reason: 'throttled' });
  });
});
