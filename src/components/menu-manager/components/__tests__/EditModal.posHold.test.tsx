// @vitest-environment jsdom
/**
 * EditModal — the "held by the POS gate" banner (Avi 2026-12-20).
 *
 * A dish on a POS-gated restaurant is not on the guest menu until the POS links
 * it. The owner has to be told, on every tab (not buried in Advanced), in words
 * that say guests can't see or order it. Only an explicit pos_sellable === false
 * raises it: undefined means "not known" and must never cry wolf, and waiter /
 * admin hosts (which pass nothing) must never show it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import EditModal from '../EditModal';
import { MenuManagerServiceProvider } from '../../context';
import type { MenuItemDisplay } from '../../../../types/restaurant';

const ITEM = {
  id: 'item-1', name: 'Butter Naan', description: '', category: 'Breads',
  canonical_category: 'Breads', price: 4, active: true, food_tags: {},
  menu_associations: [], addons: [], sides: [], recommendations: [], gallery_urls: [],
} as unknown as MenuItemDisplay;

const service = {
  updateMenuItem: vi.fn(), deleteMenuItem: vi.fn(), toggleMenuItemActive: vi.fn(),
  updateItemModifiers: vi.fn(), enhanceMenuItemImage: vi.fn(), removeMenuItemImage: vi.fn(),
} as never;

function renderModal(props: Record<string, unknown> = {}) {
  return render(
    <MenuManagerServiceProvider value={service}>
      <EditModal item={ITEM} restaurantId="rest-1" onClose={vi.fn()} onComplete={vi.fn()} {...props} />
    </MenuManagerServiceProvider>,
  );
}

describe('EditModal — POS hold banner', () => {
  it('shows on the DEFAULT tab (not only in Advanced) for a held, unlinked dish', () => {
    renderModal({ posSellable: false, posLinkStatus: null });
    const b = screen.getByTestId('edit-modal-pos-hold-banner');
    expect(b).toHaveAttribute('data-pos-hold', 'not_linked');
    expect(b.textContent).toMatch(/Not on the guest menu yet/);
    expect(b.textContent).toMatch(/POS must link this dish first/);
    expect(b.textContent).toMatch(/can't see or order it/);
  });

  it('says "confirm the link" for a suggested one', () => {
    renderModal({ posSellable: false, posLinkStatus: 'suggested' });
    const b = screen.getByTestId('edit-modal-pos-hold-banner');
    expect(b).toHaveAttribute('data-pos-hold', 'suggested');
    expect(b.textContent).toMatch(/confirm the link/);
  });

  it("says 86'd for a linked dish the gate still holds", () => {
    renderModal({ posSellable: false, posLinkStatus: 'confirmed' });
    const b = screen.getByTestId('edit-modal-pos-hold-banner');
    expect(b).toHaveAttribute('data-pos-hold', 'unavailable');
    expect(b.textContent).toMatch(/86'd on your POS/);
  });

  it('is absent when sellable, and when it is not known (never cries wolf)', () => {
    const { unmount } = renderModal({ posSellable: true, posLinkStatus: 'confirmed' });
    expect(screen.queryByTestId('edit-modal-pos-hold-banner')).toBeNull();
    unmount();
    renderModal({});                       // waiter / admin hosts pass nothing
    expect(screen.queryByTestId('edit-modal-pos-hold-banner')).toBeNull();
  });
});
