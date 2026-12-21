import { describe, it, expect } from 'vitest';
import { posHold } from '../posHold';

describe('posHold', () => {
  it('is null unless pos_sellable is EXPLICITLY false', () => {
    expect(posHold(null)).toBeNull();
    expect(posHold(undefined)).toBeNull();
    expect(posHold({})).toBeNull();
    expect(posHold({ pos_sellable: null, pos_link_status: null })).toBeNull();
    expect(posHold({ pos_sellable: true, pos_link_status: 'confirmed' })).toBeNull();
  });

  it('picks the wording from the link status', () => {
    expect(posHold({ pos_sellable: false, pos_link_status: null })!.kind).toBe('not_linked');
    expect(posHold({ pos_sellable: false })!.kind).toBe('not_linked');
    expect(posHold({ pos_sellable: false, pos_link_status: 'suggested' })!.kind).toBe('suggested');
    expect(posHold({ pos_sellable: false, pos_link_status: 'confirmed' })!.kind).toBe('unavailable');
  });

  it('every state tells the owner guests cannot see or order it', () => {
    for (const status of [null, 'suggested', 'confirmed']) {
      const h = posHold({ pos_sellable: false, pos_link_status: status })!;
      expect(`${h.title} ${h.body}`).toMatch(/Hidden from guests|Not on the guest menu/);
      expect(h.body).toMatch(/can't see or order/);
      expect(h.toast.length).toBeGreaterThan(20);
    }
  });
});
