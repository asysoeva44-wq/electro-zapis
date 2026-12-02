import { describe, expect, it } from 'vitest';
import { initialDraft, reduce, type Draft } from './bookingState';

const base: Draft = { ...initialDraft, masterId: 2, zones: ['male', 'face'], date: '2026-12-07', startMin: 600 };

describe('booking draft reducer', () => {
  it('starts empty with the default duration', () => {
    expect(initialDraft).toEqual({ zones: [], fourHands: false, durationMin: 60 });
  });

  it('switching to a master without male epilation drops `male` and clears date/slot', () => {
    const s = reduce(base, { type: 'master', masterId: 1, doesMale: false });
    expect(s.masterId).toBe(1);
    expect(s.zones).toEqual(['face']);
    expect(s.date).toBeUndefined();
    expect(s.startMin).toBeUndefined();
  });

  it('switching to another male master keeps `male`', () => {
    expect(reduce(base, { type: 'master', masterId: 4, doesMale: true }).zones).toEqual(['male', 'face']);
  });

  it('re-picking the same master keeps date and slot', () => {
    const s = reduce(base, { type: 'master', masterId: 2, doesMale: true });
    expect(s).toEqual(base);
  });

  it('adding full_body bumps a short duration to 180', () => {
    const s = reduce({ ...initialDraft, durationMin: 60 }, { type: 'toggleZone', zone: 'full_body' });
    expect(s.zones).toEqual(['full_body']);
    expect(s.durationMin).toBe(180);
  });

  it('adding full_body keeps a duration already >= 180', () => {
    expect(reduce({ ...initialDraft, durationMin: 240 }, { type: 'toggleZone', zone: 'full_body' }).durationMin).toBe(240);
  });

  it('toggling a zone off removes it and clears the slot', () => {
    const s = reduce(base, { type: 'toggleZone', zone: 'face' });
    expect(s.zones).toEqual(['male']);
    expect(s.startMin).toBeUndefined();
    expect(s.date).toBe('2026-12-07');
  });

  it('toggling a zone clears startMin', () => {
    expect(reduce(base, { type: 'toggleZone', zone: 'arms' }).startMin).toBeUndefined();
  });

  it('changing duration or four hands clears the slot', () => {
    expect(reduce(base, { type: 'duration', durationMin: 90 })).toMatchObject({ durationMin: 90, startMin: undefined });
    expect(reduce(base, { type: 'fourHands', value: true })).toMatchObject({ fourHands: true, startMin: undefined });
  });

  it('picking a date clears the slot; picking a slot sets it', () => {
    const s = reduce(base, { type: 'date', date: '2026-12-08' });
    expect(s).toMatchObject({ date: '2026-12-08', startMin: undefined });
    expect(reduce(s, { type: 'slot', startMin: 660 }).startMin).toBe(660);
  });
});
