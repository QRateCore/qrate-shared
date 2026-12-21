/**
 * "Held by the POS gate" — the one place the owner-facing copy lives.
 *
 * On a POS-gated restaurant (POS flag on AND connection healthy) a dish is only
 * on the guest menu when `recompute_pos_sellable()` says so, and a brand-new
 * dish has no confirmed POS link yet, so core starts it HELD (pos_sellable =
 * false). Guests cannot see or order it, and it is not published to the guest
 * menu, until the POS links it (Avi 2026-12-20: tell the owner clearly).
 *
 * `pos_sellable === false` is the whole trigger: core forces every row TRUE when
 * the gate is inactive, so a restaurant without a POS never sees this. The link
 * status only picks the wording, because the fix differs:
 *   - no link        -> the POS has to link it first;
 *   - suggested      -> an unapproved guess: confirm it;
 *   - confirmed link -> the POS item is 86'd / unavailable (or a required
 *                       choice is unlinked): fix it on the POS.
 *
 * Shared by the web dashboard (edit form + create toast) and the phone app, so
 * the two surfaces cannot drift apart.
 */

export type PosHoldKind = 'not_linked' | 'suggested' | 'unavailable';

export interface PosHold {
  kind: PosHoldKind;
  /** Bold first line of the banner. */
  title: string;
  /** What it means for guests and what the owner can do. */
  body: string;
  /** One sentence for a toast right after the dish is created. */
  toast: string;
}

export interface PosHoldSubject {
  pos_sellable?: boolean | null;
  pos_link_status?: string | null;
}

export function posHold(item: PosHoldSubject | null | undefined): PosHold | null {
  // Only an explicit `false`. Undefined / null is "not known" (an older core,
  // a surface that never fetched it) and must never raise a false alarm.
  if (!item || item.pos_sellable !== false) return null;

  if (item.pos_link_status === 'confirmed') {
    return {
      kind: 'unavailable',
      title: "Hidden from guests: 86'd on your POS",
      body:
        "This dish is linked to your POS, but the POS isn't offering it right now " +
        "(it's 86'd or unavailable, or a required choice isn't linked). " +
        "Guests can't see or order it until your POS has it available.",
      toast: "Hidden from guests: this dish is 86'd on your POS.",
    };
  }
  if (item.pos_link_status === 'suggested') {
    return {
      kind: 'suggested',
      title: 'Not on the guest menu yet',
      body:
        'A POS product is suggested for this dish but nobody has confirmed it. ' +
        "Guests can't see or order the dish, and it isn't published, until you confirm the link.",
      toast: 'Not on the guest menu yet: confirm the suggested POS link to publish this dish.',
    };
  }
  return {
    kind: 'not_linked',
    title: 'Not on the guest menu yet',
    body:
      "This restaurant's POS must link this dish first. " +
      "Guests can't see or order it, and it isn't published, until then.",
    toast: "Not on the guest menu yet: your POS must link this dish first. Guests can't see or order it until then.",
  };
}
