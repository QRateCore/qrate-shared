// @vitest-environment jsdom
/**
 * EditModal `imageSuggestionSlot` (owner Photo suggestions, 2026-12-12): the
 * host can show a suggested photo in the EMPTY image box. Pins: the slot is
 * called only while the item has no photo of its own (an own photo always
 * wins); a null slot result keeps the usual dashed placeholder; onPicked
 * puts the picked photo in the box as the real photo, and the slot is not
 * shown again.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import EditModal from '../EditModal';
import { MenuManagerServiceProvider } from '../../context';
import type { MenuItemDisplay } from '../../../../types/restaurant';

const BASE = {
  id: 'item-1', name: 'Paneer Tikka', description: 'Charred cottage cheese.', category: 'Starters',
  canonical_category: 'Starters', price: 320, active: true, food_tags: {}, menu_associations: [],
  addons: [], sides: [], recommendations: [], gallery_urls: [],
} as unknown as MenuItemDisplay;

const service = {
  updateMenuItem: vi.fn(), deleteMenuItem: vi.fn(), toggleMenuItemActive: vi.fn(),
  updateItemModifiers: vi.fn(), enhanceMenuItemImage: vi.fn(), removeMenuItemImage: vi.fn(),
} as never;

function renderModal(item: MenuItemDisplay, slot: unknown) {
  return render(
    <MenuManagerServiceProvider value={service}>
      <EditModal item={item} restaurantId="rest-1" onClose={vi.fn()} onComplete={vi.fn()} shell="v5" imageSuggestionSlot={slot as never} />
    </MenuManagerServiceProvider>,
  );
}

describe('EditModal — suggested photo in the empty image box', () => {
  it('shows the slot in the empty box and hands it the item', () => {
    const slot = vi.fn(() => <span data-testid="host-suggested">suggested</span>);
    renderModal(BASE, slot);
    const box = screen.getByTestId('edit-thumbnail');
    expect(box.querySelector('[data-testid="host-suggested"]')).not.toBeNull();
    expect(box.className).not.toContain('border-dashed');
    expect(slot).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'item-1', itemName: 'Paneer Tikka' }));
  });

  it('an own photo always wins: the slot is never called', () => {
    const slot = vi.fn(() => <span data-testid="host-suggested" />);
    renderModal({ ...BASE, thumbnail_url: 'https://cdn/own.jpg' } as MenuItemDisplay, slot);
    expect(slot).not.toHaveBeenCalled();
    expect(screen.queryByTestId('host-suggested')).toBeNull();
    expect(screen.getByTestId('edit-thumbnail').querySelector('img')?.getAttribute('src')).toBe('https://cdn/own.jpg');
  });

  it('a null slot result keeps the dashed "item photo" placeholder', () => {
    renderModal(BASE, () => null);
    const box = screen.getByTestId('edit-thumbnail');
    expect(box.className).toContain('border-dashed');
    expect(box.textContent).toContain('item photo');
  });

  it('onPicked shows the picked photo as the real photo and the suggestion goes away', () => {
    renderModal(BASE, ({ onPicked }: { onPicked: (u: string) => void }) => (
      <button type="button" data-testid="host-accept" onClick={() => onPicked('https://cdn/picked.jpg')}>Use</button>
    ));
    fireEvent.click(screen.getByTestId('host-accept'));
    expect(screen.queryByTestId('host-accept')).toBeNull();
    expect(screen.getByTestId('edit-thumbnail').querySelector('img')?.getAttribute('src')).toBe('https://cdn/picked.jpg');
  });
});
