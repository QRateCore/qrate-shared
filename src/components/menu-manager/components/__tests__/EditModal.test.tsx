// @vitest-environment jsdom
/**
 * Unit tests for EditModal.
 *
 * Covers:
 *  - Form initialization from item props (name, description, category, price)
 *  - Canonical category resolution: canonical_category > toCanonical(category)
 *  - Required-field validation for dish items (name, description, category)
 *  - Add-on mode: price field shown, description/category not required
 *  - Price validation: negative → error; > 10,000 → error; valid → clear error
 *  - Tab switching: food_tags default for dish; performance default for addon
 *  - Heat/spice pill selection updates form state
 *  - Save: calls updateMenuItem with correct payload
 *  - Save: active state change triggers toggleMenuItemActive
 *  - Save: addon price cascade via updateItemModifiers on dependent dishes
 *  - Delete two-confirm gate: first click → confirmation UI; second → deleteMenuItem
 *  - onComplete called with _deleted:true after successful delete
 *  - onClose called from cancel button and backdrop click
 *  - Image enhance: calls enhanceMenuItemImage, updates thumbnail
 *  - Image remove: calls removeMenuItemImage, clears thumbnail
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EditModal from '../EditModal';
import { MenuManagerServiceProvider } from '../../context';
import type {
  MenuItemDisplay,
  MenuSummary,
  MenuManagerService,
} from '../../../../types/restaurant';
import type { DietaryTagService } from '../EditModal';

// ── Module mocks ─────────────────────────────────────────────────────────────

vi.mock('../../../../utils/imageProcessing', () => ({
  processImageForUpload: vi.fn(async (f: File) => f),
}));

vi.mock('../../../../hooks/useIsMobile', () => ({
  useIsMobile: () => false,
}));

// ── Factories ─────────────────────────────────────────────────────────────────

/**
 * Set a field's text in ONE change event (same helper as EditModal.wine.test).
 * `userEvent.type` fires one event per character and EditModal (~6k lines)
 * re-renders on each, so long strings pushed tests past the 5 s timeout under
 * full-suite load. These tests pin what is saved, not per-keystroke behaviour.
 */
function typeInto(el: HTMLElement, text: string) {
  const field = el as HTMLInputElement | HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: field.value + text } });
}
function setText(el: HTMLElement, text: string) {
  fireEvent.change(el, { target: { value: text } });
}

function makeDishItem(overrides: Partial<MenuItemDisplay> = {}): MenuItemDisplay {
  return {
    id: 'item-1',
    name: 'Grilled Chicken',
    description: 'A delicious grilled chicken',
    category: 'Entrees',
    canonical_category: 'Entrees',
    price: 18,
    active: true,
    item_type: 'dish',
    thumbnail_url: null,
    associations: [],
    food_tags: {},
    addons: [],
    sides: [],
    recommendations: [],
    boost_level: null,
    chefs_special: false,
    ...overrides,
  } as MenuItemDisplay;
}

function makeAddonItem(overrides: Partial<MenuItemDisplay> = {}): MenuItemDisplay {
  return {
    id: 'addon-1',
    name: 'Extra Sauce',
    description: null,
    category: null,
    canonical_category: null,
    price: 2,
    active: true,
    item_type: 'addon',
    thumbnail_url: null,
    associations: [],
    food_tags: {},
    addons: [],
    sides: [],
    recommendations: [],
    boost_level: null,
    chefs_special: false,
    ...overrides,
  } as MenuItemDisplay;
}

function makeMenu(id: string, name: string): MenuSummary {
  return { id, name, items: [] } as unknown as MenuSummary;
}

// ── Mock service factory ──────────────────────────────────────────────────────

const MOCK_PERF = {
  carousel_views: 10,
  conversions: 2,
  card_flips: 5,
  conversion_rate: 20,
};

function makeService(overrides: Partial<MenuManagerService> = {}): MenuManagerService {
  const saved: MenuItemDisplay = makeDishItem({ name: 'Saved Name' });
  return {
    getAllMenuItems: vi.fn().mockResolvedValue([]),
    getMenus: vi.fn().mockResolvedValue([]),
    addMenuItem: vi.fn().mockResolvedValue(saved),
    updateMenuItem: vi.fn().mockResolvedValue(saved),
    deleteMenuItem: vi.fn().mockResolvedValue(undefined),
    toggleMenuItemActive: vi.fn().mockResolvedValue(undefined),
    createMenu: vi.fn().mockResolvedValue(makeMenu('m1', 'Menu 1')),
    updateMenu: vi.fn().mockResolvedValue(makeMenu('m1', 'Menu 1')),
    deleteMenu: vi.fn().mockResolvedValue(undefined),
    addItemToMenu: vi.fn().mockResolvedValue([]),
    removeItemFromMenu: vi.fn().mockResolvedValue([]),
    updateMenuItemInMenu: vi.fn().mockResolvedValue([]),
    updateItemModifiers: vi.fn().mockResolvedValue(undefined),
    approveAddonSuggestion: vi.fn().mockResolvedValue(undefined),
    getAddonItems: vi.fn().mockResolvedValue([]),
    bulkAssignModifiers: vi.fn().mockResolvedValue({ created: 0, skipped: 0, total: 0 }),
    getMenuItemImageUploadUrl: vi.fn().mockResolvedValue({ upload_url: 'https://s3.example.com/upload', s3_key: 'key1' }),
    confirmMenuItemImageUpload: vi.fn().mockResolvedValue({ thumbnail_url: 'https://cdn.example.com/img.jpg' }),
    enhanceMenuItemImage: vi.fn().mockResolvedValue({ thumbnail_url: 'https://cdn.example.com/enhanced.jpg' }),
    generateMenuItemImage: vi.fn().mockResolvedValue({ thumbnail_url: 'https://cdn.example.com/gen.jpg' }),
    removeMenuItemImage: vi.fn().mockResolvedValue(undefined),
    // Full shape required — component renders perfData.carousel_views.toLocaleString() directly
    getMenuItemPerformance: vi.fn().mockResolvedValue(MOCK_PERF),
    ...overrides,
  } as unknown as MenuManagerService;
}

// ── Render helper ─────────────────────────────────────────────────────────────

interface RenderConfig {
  item?: MenuItemDisplay;
  menus?: MenuSummary[];
  allItems?: MenuItemDisplay[];
  ownerFoodCategories?: string[];
  isNewItem?: boolean;
  forceAddon?: boolean;
  preselectedDishIds?: string[];
  onSaveNewItem?: (data: { name: string; description: string; category: string; food_tags: Record<string, unknown>; item_type: 'dish' | 'addon'; price?: number | null }) => Promise<MenuItemDisplay>;
  onDishAddonsChange?: (dishId: string, nextAddons: unknown[]) => void;
  service?: MenuManagerService;
  dietaryTagService?: DietaryTagService;
  customAllergens?: string[];
  customDietary?: string[];
  allergenDefaults?: string[];
  dietaryDefaults?: string[];
  onClose?: () => void;
  onComplete?: (updated: MenuItemDisplay & { _deleted?: boolean }) => void;
  heatLabels?: string[];
  /**
   * Optional Groupings tab content. The owner-webapp passes its
   * GroupingsSection via this slot once a dish has a real DB id —
   * EditModal only renders the Groupings tab when this is non-null.
   */
  groupingsSlot?: React.ReactNode;
  /** 2026-09-02 — Pairings tab content (the recommendations grouping). */
  pairingsSlot?: React.ReactNode;
  /** 2026-10-18 — Recipe tab content (owner Kitchen Ops). */
  recipeSlot?: React.ReactNode;
  menuIncludesSlot?: (menuId: string) => React.ReactNode;
  onCreateLabel?: (kind: 'dietary' | 'allergen', name: string) => Promise<string>;
  /** PDD 2026-05-26 — drives the BYO toggle's enabled/disabled state. */
  groupingsCount?: number;
}

function renderModal(config: RenderConfig = {}) {
  const {
    item = makeDishItem(),
    menus = [],
    allItems = [],
    ownerFoodCategories = [],
    isNewItem = false,
    forceAddon = false,
    preselectedDishIds,
    onSaveNewItem,
    onDishAddonsChange,
    service = makeService(),
    dietaryTagService,
    customAllergens,
    customDietary,
    allergenDefaults,
    dietaryDefaults,
    onClose = vi.fn(),
    onComplete = vi.fn(),
    heatLabels,
    groupingsSlot,
    pairingsSlot,
    recipeSlot,
    menuIncludesSlot,
    onCreateLabel,
    groupingsCount,
  } = config;

  render(
    <MenuManagerServiceProvider value={service}>
      <EditModal
        item={item}
        ownerFoodCategories={ownerFoodCategories}
        restaurantId="rest-1"
        menus={menus}
        allItems={allItems}
        isNewItem={isNewItem}
        forceAddon={forceAddon}
        preselectedDishIds={preselectedDishIds}
        onSaveNewItem={onSaveNewItem}
        onDishAddonsChange={onDishAddonsChange}
        dietaryTagService={dietaryTagService}
        customAllergens={customAllergens}
        customDietary={customDietary}
        allergenDefaults={allergenDefaults}
        dietaryDefaults={dietaryDefaults}
        onClose={onClose}
        onComplete={onComplete}
        heatLabels={heatLabels}
        groupingsSlot={groupingsSlot}
        pairingsSlot={pairingsSlot}
        recipeSlot={recipeSlot}
        menuIncludesSlot={menuIncludesSlot}
        onCreateLabel={onCreateLabel}
        groupingsCount={groupingsCount}
      />
    </MenuManagerServiceProvider>,
  );

  return { service, dietaryTagService, onClose, onComplete };
}

function makeDietaryTagService(overrides: Partial<DietaryTagService> = {}): DietaryTagService {
  return {
    setItemTags: vi.fn().mockResolvedValue(undefined),
    markReviewed: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

/** v3: the spice-picker switches moved from Basics to Advanced details. */
// Spice switches: Basics in the classic shell, Advanced details in v5 — look
// where they are first, then open Advanced.
function spiceEl(id: string) { const here = screen.queryByTestId(id); if (here) return here; openAdvanced(); return screen.getByTestId(id); }
function spiceQ(id: string) { const here = screen.queryByTestId(id); if (here) return here; openAdvanced(); return screen.queryByTestId(id); }
function openAdvanced() {
  const tab = screen.queryByTestId('tab-advanced');
  if (tab) fireEvent.click(tab);
}

describe('EditModal — form initialization', () => {
  it('renders the modal with the item name in the name field', () => {
    renderModal({ item: makeDishItem({ name: 'Truffle Pasta' }) });
    const nameInput = screen.getByTestId('edit-name-input') as HTMLInputElement;
    expect(nameInput.value).toBe('Truffle Pasta');
  });

  it('renders the item description in the description field', () => {
    renderModal({ item: makeDishItem({ description: 'Rich and creamy' }) });
    const descInput = screen.getByTestId('edit-description-input') as HTMLTextAreaElement;
    expect(descInput.value).toBe('Rich and creamy');
  });

  it('initializes the Raw Category select from item.category', () => {
    // 2026-06-11: edit-category-select is now the "Raw Category" control bound
    // to the item's scraped category label (item.category), not the canonical
    // course. The former "Mapped Course" (canonical) dropdown was removed.
    renderModal({ item: makeDishItem({ canonical_category: 'Desserts', category: 'Sweets' }) });
    const select = screen.getByTestId('edit-category-select');
    expect(select.textContent).toContain('Sweets');
  });

  it('falls back to toCanonical(category) when canonical_category is absent', () => {
    renderModal({ item: makeDishItem({ canonical_category: null, category: 'Salads' }) });
    const select = screen.getByTestId('edit-category-select');
    expect(select.textContent).toContain('Salads');
  });

  it('includes owner-created categories in the Raw Category dropdown (PDD 2026-06-12 #3)', async () => {
    // An owner-created category with zero dishes wasn't selectable before — the
    // options came only from existing items' categories.
    const user = userEvent.setup();
    renderModal({
      item: makeDishItem({ category: 'Mains' }),
      allItems: [makeDishItem({ id: 'x', category: 'Mains' })],
      ownerFoodCategories: ['Tapas'],
    });
    await user.click(screen.getByTestId('edit-category-select'));
    const listbox = screen.getByTestId('edit-category-select-listbox');
    expect(within(listbox).getByRole('option', { name: 'Tapas' })).toBeInTheDocument();
  });

  it('de-dupes owner categories against item categories case-insensitively (PDD 2026-06-12 #3)', async () => {
    const user = userEvent.setup();
    renderModal({
      item: makeDishItem({ category: 'Mains' }),
      allItems: [makeDishItem({ id: 'x', category: 'Mains' })],
      ownerFoodCategories: ['mains'], // collides with 'Mains' (first-seen casing wins)
    });
    await user.click(screen.getByTestId('edit-category-select'));
    const listbox = screen.getByTestId('edit-category-select-listbox');
    // Only one Mains-family option (the item's 'Mains'); 'mains' must not double up.
    const mainsOptions = within(listbox)
      .getAllByRole('option')
      .filter((o) => (o.textContent ?? '').trim().toLowerCase() === 'mains');
    expect(mainsOptions).toHaveLength(1);
    expect(mainsOptions[0].textContent?.trim()).toBe('Mains');
  });

  it('initializes active toggle from item.active (inactive → aria-pressed false)', () => {
    renderModal({ item: makeDishItem({ active: false }) });
    const toggle = screen.getByTestId('edit-active-toggle');
    // The toggle is a <button aria-pressed={isActive}>, not a checkbox
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('treats item.active=undefined as active by default (aria-pressed true)', () => {
    renderModal({ item: makeDishItem({ active: undefined as unknown as boolean }) });
    const toggle = screen.getByTestId('edit-active-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('EditModal — page-centred (portal)', () => {
  it('modal mode renders the window and its scrim at the document root, outside any transformed panel', () => {
    renderModal();
    // An ancestor with a transform (the workspace load animation) would
    // otherwise be the containing block of position:fixed and centre the
    // window on that panel (Avi, 2026-11-11).
    expect(screen.getByTestId('edit-item-modal').parentElement).toBe(document.body);
    expect(screen.getByTestId('edit-modal-backdrop').parentElement).toBe(document.body);
  });
});

describe('EditModal — tab defaults', () => {
  it('shows food_tags tab by default for dish items', () => {
    renderModal({ item: makeDishItem() });
    // food_tags tab should be present and the heat/spice section should be visible
    expect(screen.getByTestId('tab-food_tags')).toBeInTheDocument();
  });

  it('shows the basic-info panel for dish items (not addon-basic-info)', () => {
    renderModal({ item: makeDishItem() });
    expect(screen.getByTestId('dish-basic-info')).toBeInTheDocument();
    expect(screen.queryByTestId('addon-basic-info')).not.toBeInTheDocument();
  });

  it('shows addon-basic-info panel for addon items', () => {
    renderModal({ item: makeAddonItem() });
    expect(screen.getByTestId('addon-basic-info')).toBeInTheDocument();
    expect(screen.queryByTestId('dish-basic-info')).not.toBeInTheDocument();
  });

  it('renders performance tab for addon items by default', () => {
    renderModal({ item: makeAddonItem() });
    // Performance tab should be the default active tab for addons
    expect(screen.getByTestId('tab-performance')).toBeInTheDocument();
  });

  it('renders only the food_tags tab for new dish items (PDD Phase E Step 13)', () => {
    // PDD 2026-05-10 collapse-addons-recs Phase E Step 13 — Add-ons +
    // Recommendations tabs removed from dish editing. Both concerns
    // now live in the Groupings tab, but the Groupings tab itself
    // requires a saved item (it lazily fetches /owner/menu-items/{id}/
    // groupings, which doesn't exist for drafts). New-item editing
    // therefore shows only Food Tags; the user saves first, then
    // accesses Groupings on the now-saved item.
    renderModal({
      item: makeDishItem({ id: '__draft__', name: '' }),
      isNewItem: true,
      onSaveNewItem: vi.fn(),
    });
    expect(screen.getByTestId('tab-food_tags')).toBeInTheDocument();
    expect(screen.queryByTestId('tab-addons')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-recommendations')).not.toBeInTheDocument();
  });

  it('renders Food Tags · Groupings · Performance for a saved dish with groupingsSlot (PDD Phase E Step 13)', () => {
    // PDD 2026-05-10 — the post-collapse tab list. Add-ons +
    // Recommendations are NOT in the tab bar; their workflows
    // (member management, AI suggestion approval) are reachable via
    // the Groupings tab (the `addons` and `recommendations` default
    // groupings, surfaced with pinned ordering + AI banner from
    // Step 12).
    renderModal({
      item: makeDishItem({ id: 'saved-dish-1', name: 'Saved Dish' }),
      groupingsSlot: <div data-testid="test-groupings-slot">slot</div>,
    });

    expect(screen.getByTestId('tab-food_tags')).toBeInTheDocument();
    expect(screen.getByTestId('tab-groupings')).toBeInTheDocument();
    expect(screen.getByTestId('tab-performance')).toBeInTheDocument();
    expect(screen.queryByTestId('tab-addons')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-recommendations')).not.toBeInTheDocument();
  });

  it('renders Food Tags · Performance when groupingsSlot is not provided', () => {
    // Practical-zero edge case: FoodItemsManagerClient threads
    // groupingsSlot unconditionally for dish items, so this branch
    // shouldn't fire in production. Kept as a defensive contract.
    renderModal({
      item: makeDishItem({ id: 'saved-dish-2', name: 'Saved Dish' }),
    });

    expect(screen.getByTestId('tab-food_tags')).toBeInTheDocument();
    expect(screen.getByTestId('tab-performance')).toBeInTheDocument();
    expect(screen.queryByTestId('tab-groupings')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-addons')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-recommendations')).not.toBeInTheDocument();
  });
});

describe('EditModal — validation: dish items', () => {
  it('blocks save when name is empty', async () => {
    const user = userEvent.setup();
    const service = makeService();
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem({ name: 'Chicken' }), service, onComplete });

    const nameInput = screen.getByTestId('edit-name-input') as HTMLInputElement;
    await user.tripleClick(nameInput);
    await user.keyboard('{Backspace}');

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).not.toHaveBeenCalled();
    });
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('allows save when category is empty for a dish item (category is optional)', async () => {
    // 2026-06-11: the former required "Mapped Course" (canonical) was replaced
    // by an OPTIONAL "Raw Category" control — an empty category no longer blocks
    // save. Name + description remain required (covered by sibling tests).
    const user = userEvent.setup();
    const service = makeService();
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem({ canonical_category: null, category: null }), service, onComplete });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
  });

  it('blocks save when description is empty for a dish item', async () => {
    const user = userEvent.setup();
    const service = makeService();
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem({ description: '' }), service, onComplete });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).not.toHaveBeenCalled();
    });
  });
});

describe('EditModal — validation: addon price', () => {
  it('input handler silently rejects negative values (sets price to null)', async () => {
    // The onChange handler runs: `Number.isFinite(n) && n >= 0 ? n : null`
    // Negative numbers fail the >= 0 check, so price becomes null rather than showing an error.
    // This test documents that behaviour so future maintainers don't expect a UI error for negative input.
    renderModal({ item: makeAddonItem({ price: null }) });
    const priceInput = screen.getByTestId('edit-price-input') as HTMLInputElement;

    // Fire change directly with a negative value
    fireEvent.change(priceInput, { target: { value: '-5' } });

    // Price input should show empty (null price renders as empty string)
    expect(priceInput.value).toBe('');
  });

  it('blocks save and shows error when price exceeds 10,000', async () => {
    const user = userEvent.setup();
    const service = makeService();
    renderModal({ item: makeAddonItem({ price: null }), service });

    const priceInput = screen.getByTestId('edit-price-input') as HTMLInputElement;
    // type a value > 10,000 — the onChange handler accepts it (non-negative, finite)
    fireEvent.change(priceInput, { target: { value: '99999' } });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).not.toHaveBeenCalled();
    });
  });

  it('allows save with a valid price of 0', async () => {
    const user = userEvent.setup();
    const savedAddon = makeAddonItem({ name: 'Extra Sauce', price: 0 });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(savedAddon) });
    const onComplete = vi.fn();
    renderModal({ item: makeAddonItem({ name: 'Extra Sauce', price: null }), service, onComplete });

    const priceInput = screen.getByTestId('edit-price-input') as HTMLInputElement;
    fireEvent.change(priceInput, { target: { value: '0' } });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
  });
});

describe('EditModal — save behaviour', () => {
  it('calls updateMenuItem with trimmed name, description, category, food_tags', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({ name: 'Chicken', description: 'Grilled', canonical_category: 'Entrees' }),
      service,
      onComplete,
    });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalledWith(
        'item-1',
        expect.objectContaining({
          name: 'Chicken',
          description: 'Grilled',
          food_tags: expect.any(Object),
          item_type: 'dish',
        }),
      );
    });
    // Dishes must NOT send price in save payload
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates).not.toHaveProperty('price');
  });

  it('calls updateMenuItem with price for addon items', async () => {
    const user = userEvent.setup();
    const savedAddon = makeAddonItem({ name: 'Extra Sauce', price: 3 });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(savedAddon) });
    const onComplete = vi.fn();
    renderModal({ item: makeAddonItem({ name: 'Extra Sauce', price: 2 }), service, onComplete });

    const priceInput = screen.getByTestId('edit-price-input') as HTMLInputElement;
    fireEvent.change(priceInput, { target: { value: '3' } });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalledWith(
        'addon-1',
        expect.objectContaining({ price: 3, item_type: 'addon' }),
      );
    });
  });

  it('calls onComplete with the updated item after a successful save', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem({ name: 'Saved Name' });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem(), service, onComplete });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ id: 'item-1' }));
    });
  });

  it('shows save error when updateMenuItem rejects', async () => {
    const user = userEvent.setup();
    const service = makeService({
      updateMenuItem: vi.fn().mockRejectedValue(new Error('Network error')),
    });
    renderModal({ item: makeDishItem(), service });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('edit-save-error')).toBeInTheDocument();
    });
  });
});

// ===========================================================================
// PDD 2026-05-15 — spice_modifier_enabled per-item opt-out
// ===========================================================================
// The toggle gates whether the patron-side composition page renders a
// spice-level slider. Default TRUE so legacy items keep the slider.
// Tests below pin:
//   - the toggle is hidden for add-ons (never reach the composition page)
//   - the toggle is hidden for Desserts (auto-hide patron-side regardless)
//   - the toggle hydrates from item.spice_modifier_enabled
//   - the save payload includes spice_modifier_enabled
//   - toggling the switch flips the value sent on save
//
// Companion backend round-trip pin:
//   qrate-core/backend/lambdas/api/tests/test_owner_spice_modifier.py
describe('EditModal — spice_modifier_enabled toggle (PDD 2026-05-15)', () => {
  it('renders the spice-modifier toggle on a non-dessert dish', () => {
    renderModal({ item: makeDishItem({ category: 'Entrees', canonical_category: 'Entrees' }) });
    expect(spiceEl('spice-modifier-toggle')).toBeInTheDocument();
  });

  it('hides the spice-modifier toggle on Desserts (patron auto-hides regardless)', () => {
    renderModal({ item: makeDishItem({ category: 'Desserts', canonical_category: 'Desserts' }) });
    expect(spiceQ('spice-modifier-toggle')).not.toBeInTheDocument();
  });

  it('hides the spice-modifier toggle for add-ons (never reach composition page)', () => {
    renderModal({ item: makeAddonItem() });
    // Add-ons land on the performance tab by default, but even after
    // switching tabs the toggle should never render. Just assert absence
    // in the current render.
    expect(spiceQ('spice-modifier-toggle')).not.toBeInTheDocument();
  });

  it('initialises ON when item.spice_modifier_enabled is true', () => {
    renderModal({
      item: makeDishItem({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        spice_modifier_enabled: true,
      } as any),
    });
    expect(spiceEl('spice-modifier-toggle').getAttribute('aria-checked')).toBe('true');
  });

  it('initialises OFF when item.spice_modifier_enabled is false', () => {
    renderModal({
      item: makeDishItem({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        spice_modifier_enabled: false,
      } as any),
    });
    expect(spiceEl('spice-modifier-toggle').getAttribute('aria-checked')).toBe('false');
  });

  it('initialises ON when item.spice_modifier_enabled is undefined (legacy row)', () => {
    // The `?? true` fallback in EditModal preserves the pre-PDD default
    // behaviour for items that haven't been touched since the migration.
    renderModal({ item: makeDishItem() });
    expect(spiceEl('spice-modifier-toggle').getAttribute('aria-checked')).toBe('true');
  });

  it('save payload defaults spice_modifier_enabled=true for legacy items', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({ item: makeDishItem(), service });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.spice_modifier_enabled).toBe(true);
  });

  it('toggle OFF then save sends spice_modifier_enabled=false (the bug repro)', async () => {
    // Repro of the original report: owner toggles OFF, hits save. Before
    // the backend fix the GET stripped the field on reopen — but the SAVE
    // payload itself has always been correct. This test pins that the
    // save payload carries the user's choice.
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({
      item: makeDishItem({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        spice_modifier_enabled: true,
      } as any),
      service,
    });

    await user.click(spiceEl('spice-modifier-toggle'));
    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.spice_modifier_enabled).toBe(false);
  });

  it('hydrated OFF item stays OFF on save (proves no `?? true` over-write)', async () => {
    // Regression guard for the reopen path. Once the backend GET surfaces
    // false, EditModal must respect that value end-to-end through save.
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({
      item: makeDishItem({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        spice_modifier_enabled: false,
      } as any),
      service,
    });

    // No toggle interaction — just save.
    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.spice_modifier_enabled).toBe(false);
  });
});

// ===========================================================================
// PDD 2026-07-17 — split into TWO independent toggles (reverts STR-680)
// ===========================================================================
// "Show spice picker" (spice-modifier-toggle) controls picker VISIBILITY;
// "Require a spice selection" (spice-required-toggle) controls whether picking
// is MANDATORY. The required toggle is disabled/greyed while the picker is off,
// and the backend force-reverts spice_selection_required to false in that case.
// On save both fields are sent independently. Patron enforcement: visibility via
// itemShowsSpicePicker, requirement via itemRequiresSpice.
describe('EditModal — split spice toggles (PDD 2026-07-17)', () => {
  it('renders the "Show spice picker" (visibility) toggle on a non-dessert dish', () => {
    renderModal({ item: makeDishItem({ category: 'Entrees', canonical_category: 'Entrees' }) });
    expect(spiceEl('spice-modifier-toggle')).toBeInTheDocument();
  });

  it('renders the separate "Require a spice selection" toggle when the picker is on', () => {
    renderModal({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      item: makeDishItem({ spice_modifier_enabled: true } as any),
    });
    const req = spiceEl('spice-required-toggle');
    expect(req).toBeInTheDocument();
    expect(req).not.toBeDisabled();
    expect(req.getAttribute('aria-checked')).toBe('true'); // default preserves prior behaviour
  });

  it('disables the required toggle (and reads unchecked) when the picker is off', () => {
    renderModal({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      item: makeDishItem({ spice_modifier_enabled: false, spice_selection_required: true } as any),
    });
    const req = spiceEl('spice-required-toggle');
    expect(req).toBeDisabled();
    expect(req.getAttribute('aria-checked')).toBe('false');
  });

  it('save sends spice_selection_required=false for a visible-but-optional item', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      item: makeDishItem({ spice_modifier_enabled: true, spice_selection_required: true } as any),
      service,
    });

    // Flip requirement off, leaving the picker visible.
    await user.click(spiceEl('spice-required-toggle'));
    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => { expect(service.updateMenuItem).toHaveBeenCalled(); });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.spice_modifier_enabled).toBe(true);
    expect(updates.spice_selection_required).toBe(false);
  });

  it('save sends spice_selection_required=true when required is on and picker is ON', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      item: makeDishItem({ spice_modifier_enabled: true } as any),
      service,
    });

    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => { expect(service.updateMenuItem).toHaveBeenCalled(); });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.spice_modifier_enabled).toBe(true);
    expect(updates.spice_selection_required).toBe(true);
  });

  it('toggling Spice Modifier OFF makes save mirror spice_selection_required=false', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      item: makeDishItem({ spice_modifier_enabled: true } as any),
      service,
    });

    await user.click(spiceEl('spice-modifier-toggle'));
    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => { expect(service.updateMenuItem).toHaveBeenCalled(); });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.spice_modifier_enabled).toBe(false);
    expect(updates.spice_selection_required).toBe(false);
  });

  it('omits both spice fields for add-ons (never reach the composition page)', () => {
    renderModal({ item: makeAddonItem() });
    expect(spiceQ('spice-modifier-toggle')).not.toBeInTheDocument();
    expect(spiceQ('spice-required-toggle')).not.toBeInTheDocument();
  });

  it('hides the Spice Modifier toggle for Desserts', () => {
    renderModal({ item: makeDishItem({ category: 'Desserts', canonical_category: 'Desserts' }) });
    expect(spiceQ('spice-modifier-toggle')).not.toBeInTheDocument();
    expect(spiceQ('spice-required-toggle')).not.toBeInTheDocument();
  });
});

// ===========================================================================
// onComplete contract — server response propagates to local list state
// ===========================================================================
// RCA 2026-05-15: the EditModal save used to manually whitelist which fields
// from the PUT response made it into the `updated` object passed to
// onComplete. Any field NOT in the whitelist was silently dropped — the
// parent's replaceItem() then held a stale copy until a hard page refresh
// re-fetched the item. The bug manifested as "I toggle Spice Modifier OFF,
// save, close, reopen → toggle is back ON" even though the DB had been
// written correctly.
//
// Fix: spread `...saved` (PUT response) on top of `...item` so every field
// the backend echoes flows through automatically. New backend fields are
// reactive on day one without touching EditModal.
//
// These tests pin that contract.
describe('EditModal — onComplete propagates the server response (PDD 2026-05-15)', () => {
  it('onComplete carries spice_modifier_enabled from the PUT response', async () => {
    const user = userEvent.setup();
    // Server confirms FALSE — exactly the bug repro from the user report.
    const saved = makeDishItem({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      spice_modifier_enabled: false,
    } as any);
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        spice_modifier_enabled: true,
      } as any),
      service,
      onComplete,
    });

    await user.click(spiceEl('spice-modifier-toggle'));
    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalled();
    });
    const updated = onComplete.mock.calls[0][0];
    // BEFORE the fix this would have been true (the pre-save spread).
    expect(updated.spice_modifier_enabled).toBe(false);
  });

  it('onComplete carries arbitrary new fields from the PUT response (no whitelist)', async () => {
    // Future-proofing pin: any field the backend adds to the PUT response
    // schema should flow through to onComplete without a corresponding
    // change in EditModal. This is the architectural guarantee.
    const user = userEvent.setup();
    const saved = {
      ...makeDishItem(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      hypothetical_new_field: 'server-confirmed-value',
    } as any;
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem(), service, onComplete });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    const updated = onComplete.mock.calls[0][0];
    expect(updated.hypothetical_new_field).toBe('server-confirmed-value');
  });

  it('onComplete preserves heavy fields the PUT response does not echo (gallery_urls, etc.)', async () => {
    // The PUT response is the SUBSET shape — it doesn't include
    // gallery_urls, addons/sides/recommendations/groupings, etc. The
    // optimistic merge must preserve those from the pre-save item or the
    // EditModal's reopen would show empty arrays for everything.
    const user = userEvent.setup();
    const saved = makeDishItem({ name: 'Renamed' });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        gallery_urls: ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'],
      } as any),
      service,
      onComplete,
    });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    const updated = onComplete.mock.calls[0][0];
    expect(updated.gallery_urls).toEqual(['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg']);
    // And the renamed name from the server response also propagated.
    expect(updated.name).toBe('Renamed');
  });

  it('onComplete: locally-managed fields override the server response (canonical_category)', async () => {
    // canonical_category is tracked locally in the modal and written via the
    // CHECK constraint on the `category` column path — the PUT response
    // carries the raw `category` field, not canonical_category. The explicit
    // override in the merge must keep local state authoritative.
    const user = userEvent.setup();
    const saved = makeDishItem({ name: 'Renamed' });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({ canonical_category: 'Appetizers', category: 'Starters' }),
      service,
      onComplete,
    });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    const updated = onComplete.mock.calls[0][0];
    // The PUT response's `category` field doesn't clobber canonical_category.
    expect(updated.canonical_category).toBe('Appetizers');
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Field-by-field reactivity pins. Each test changes one user-visible field,
  // simulates the server confirming the new value, and asserts that the new
  // value flows through onComplete. Together with the architectural "carries
  // arbitrary new fields" test above, these guard against any regression
  // where one field becomes non-reactive without all of them dropping out.
  // ───────────────────────────────────────────────────────────────────────────

  it('rename: edited name flows through to onComplete', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem({ name: 'Truffle Pasta' });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem({ name: 'Old Name' }), service, onComplete });

    const nameInput = screen.getByTestId('edit-name-input') as HTMLInputElement;
    setText(nameInput, 'Truffle Pasta');

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(onComplete.mock.calls[0][0].name).toBe('Truffle Pasta');
  });

  it('description edit flows through to onComplete', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem({ description: 'Rich and creamy' });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({ description: 'Old description' }),
      service,
      onComplete,
    });

    const descInput = screen.getByTestId('edit-description-input') as HTMLTextAreaElement;
    setText(descInput, 'Rich and creamy');

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(onComplete.mock.calls[0][0].description).toBe('Rich and creamy');
  });

  it('addon price edit flows through to onComplete', async () => {
    // Price is the addon path's analog of spice_modifier_enabled — only
    // sent on the PUT when item_type='addon'. Pin that the server-confirmed
    // price returns to the parent so editing add-on prices doesn't need
    // a page refresh either.
    const user = userEvent.setup();
    const saved = makeAddonItem({ name: 'Extra Sauce', price: 3.5 });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeAddonItem({ name: 'Extra Sauce', price: 2 }),
      service,
      onComplete,
    });

    const priceInput = screen.getByTestId('edit-price-input') as HTMLInputElement;
    fireEvent.change(priceInput, { target: { value: '3.5' } });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(onComplete.mock.calls[0][0].price).toBe(3.5);
  });

  it('food_tags edit (heat/spice pill) flows through to onComplete', async () => {
    // Heat/spice round-trips via the food_tags JSONB merge: the EditModal
    // sends food_tags.heat_spice in the PUT payload, the backend re-emits
    // the merged JSONB on the response, and the optimistic merge spreads
    // it back through. Pin that the merged `updated` object exposes the
    // new heat_spice value so the parent's replaceItem doesn't render
    // the pre-save state on reopen.
    const user = userEvent.setup();
    // Simulate the real backend response: food_tags JSONB carries
    // heat_spice after the PUT applied the new value.
    const saved = makeDishItem({
      food_tags: { heat_spice: 'Hot' } as unknown as ReturnType<typeof makeDishItem>['food_tags'],
    });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({ food_tags: {} }),
      service,
      onComplete,
    });

    fireEvent.click(screen.getByTestId('tab-dietary'));
    await user.selectOptions(screen.getByTestId('heat-spice-select'), 'Hot');
    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    const updated = onComplete.mock.calls[0][0];
    expect((updated.food_tags as { heat_spice?: string }).heat_spice).toBe('Hot');
  });

  it('food_tags edit (heat/spice via separate /spice endpoint callback)', async () => {
    // When `onHeatSpiceUpdate` is wired (separate canonical /spice
    // endpoint, not the PUT), the merge's mergedFoodTags override
    // re-attaches heat_spice from local state directly — the PUT
    // response's food_tags can be empty and the value still propagates.
    const user = userEvent.setup();
    const onHeatSpiceUpdate = vi.fn().mockResolvedValue(undefined);
    // saved.food_tags is empty here — the override path must fill in heat_spice.
    const saved = makeDishItem({ food_tags: {} });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal
          item={makeDishItem({ food_tags: {} })}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={onComplete}
          onHeatSpiceUpdate={onHeatSpiceUpdate}
        />
      </MenuManagerServiceProvider>,
    );

    fireEvent.click(screen.getByTestId('tab-dietary'));
    await user.selectOptions(screen.getByTestId('heat-spice-select'), 'Hot');
    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    // The canonical /spice callback fires…
    expect(onHeatSpiceUpdate).toHaveBeenCalledWith('item-1', 'Hot');
    // …and the override block puts heat_spice into the merged food_tags
    // so the parent sees the new value without a refetch.
    const updated = onComplete.mock.calls[0][0];
    expect((updated.food_tags as { heat_spice?: string }).heat_spice).toBe('Hot');
  });

  it('active toggle flows through to onComplete (managed via toggleMenuItemActive)', async () => {
    // active is one of the explicit overrides — it's NOT in the PUT
    // response so the local isActive state is the source of truth.
    // Pin that flipping it during save propagates correctly.
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem({ active: true }), service, onComplete });

    await user.click(screen.getByTestId('edit-active-toggle'));
    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(onComplete.mock.calls[0][0].active).toBe(false);
  });

  it('spread order: explicit overrides win over the PUT response', async () => {
    // Defense-in-depth — explicitly verify that the 3rd layer of the merge
    // (the explicit overrides) takes precedence over `...saved` (layer 2).
    // If someone accidentally re-orders the spread, this test fails.
    const user = userEvent.setup();
    // Server returns canonical_category='Entrees' in the PUT response
    // (defensively — backend currently doesn't echo this field at all,
    // but the test simulates a future schema where it might).
    const saved = {
      ...makeDishItem(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      canonical_category: 'Entrees',
    } as any;
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    const onComplete = vi.fn();
    renderModal({
      item: makeDishItem({ canonical_category: 'Appetizers' }),
      service,
      onComplete,
    });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    // The local-state override (category dropdown = 'Appetizers') must
    // win over the server's `canonical_category: 'Entrees'`.
    expect(onComplete.mock.calls[0][0].canonical_category).toBe('Appetizers');
  });
});

describe('EditModal — active toggle + save', () => {
  it('calls toggleMenuItemActive when active state changes during save', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem({ active: false });
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({ item: makeDishItem({ active: true }), service });

    // Toggle from active → inactive
    const toggle = screen.getByTestId('edit-active-toggle');
    await user.click(toggle);

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.toggleMenuItemActive).toHaveBeenCalledWith('item-1', false);
    });
  });

  it('does NOT call toggleMenuItemActive when active state is unchanged', async () => {
    const user = userEvent.setup();
    const service = makeService();
    renderModal({ item: makeDishItem({ active: true }), service });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    expect(service.toggleMenuItemActive).not.toHaveBeenCalled();
  });
});


describe('EditModal — heat/spice select (Dietary & allergens, STR-977)', () => {
  it('renders the heat/spice <select> with a Not-applicable option on the Dietary & allergens section', () => {
    renderModal({ item: makeDishItem() });
    // Spice level sits in Dietary & allergens (Owner Portal redesign); Basics is the default.
    expect(screen.queryByTestId('heat-spice-select')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tab-dietary'));
    const select = screen.getByTestId('heat-spice-select') as HTMLSelectElement;
    expect(select).toBeInTheDocument();
    // Not applicable (empty value) + the active heat labels are the options.
    expect(within(select).getByRole('option', { name: 'Not applicable' })).toBeInTheDocument();
  });

  it('includes selected heat_spice value in save payload', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({ item: makeDishItem({ food_tags: {} }), service });

    // Choose "Hot" from the spice dropdown.
    fireEvent.click(screen.getByTestId('tab-dietary'));
    await user.selectOptions(screen.getByTestId('heat-spice-select'), 'Hot');

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
      expect((updates.food_tags as Record<string, string>).heat_spice).toBe('Hot');
    });
  });

  it('selecting N/A clears the heat_spice value', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({
      item: makeDishItem({ food_tags: { heat_spice: 'Mild' } as unknown as ReturnType<typeof makeDishItem>['food_tags'] }),
      service,
    });

    fireEvent.click(screen.getByTestId('tab-dietary'));
    await user.selectOptions(screen.getByTestId('heat-spice-select'), '');
    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
      expect((updates.food_tags as Record<string, string>).heat_spice).toBeUndefined();
    });
  });

  it('initializes the heat/spice <select> value from item.food_tags.heat_spice', () => {
    renderModal({ item: makeDishItem({ food_tags: { heat_spice: 'Mild' } as unknown as ReturnType<typeof makeDishItem>['food_tags'] }) });
    fireEvent.click(screen.getByTestId('tab-dietary'));
    const select = screen.getByTestId('heat-spice-select') as HTMLSelectElement;
    expect(select.value).toBe('Mild');
  });
});

// STR-977: the owner-side "Patron sees" heat preview (HeatSpicePreview /
// edit-modal-heat-preview, STR-478) was REMOVED — heat/spice moved to the
// Dish Properties tab as an N/A-default <select>. Its tests are deleted here.

describe('EditModal — delete two-confirm gate', () => {
  it('shows delete confirmation UI on first click of delete-item-btn', async () => {
    const user = userEvent.setup();
    const service = makeService();
    renderModal({ item: makeDishItem(), service });

    await user.click(screen.getByTestId('edit-more-actions-btn'));
    await user.click(screen.getByTestId('delete-item-btn'));
    // After first click, confirmation UI appears
    expect(screen.getByTestId('delete-item-confirm')).toBeInTheDocument();
    expect(screen.getByTestId('delete-item-cancel')).toBeInTheDocument();
    // deleteMenuItem must NOT have been called yet
    expect(service.deleteMenuItem).not.toHaveBeenCalled();
  });

  it('calls deleteMenuItem on second click (confirm)', async () => {
    const user = userEvent.setup();
    const service = makeService();
    const onComplete = vi.fn();
    renderModal({ item: makeDishItem(), service, onComplete });

    await user.click(screen.getByTestId('edit-more-actions-btn'));
    await user.click(screen.getByTestId('delete-item-btn'));
    await user.click(screen.getByTestId('delete-item-confirm'));

    await waitFor(() => {
      expect(service.deleteMenuItem).toHaveBeenCalledWith('item-1');
    });
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ _deleted: true }));
  });

  it('cancels delete when delete-item-cancel is clicked after first confirm', async () => {
    const user = userEvent.setup();
    const service = makeService();
    renderModal({ item: makeDishItem(), service });

    await user.click(screen.getByTestId('edit-more-actions-btn'));
    await user.click(screen.getByTestId('delete-item-btn'));
    await user.click(screen.getByTestId('delete-item-cancel'));

    // Confirm button gone; delete button back
    await waitFor(() => {
      expect(screen.queryByTestId('delete-item-confirm')).not.toBeInTheDocument();
    });
    expect(service.deleteMenuItem).not.toHaveBeenCalled();
  });

  it('shows delete error when deleteMenuItem rejects', async () => {
    const user = userEvent.setup();
    const service = makeService({
      deleteMenuItem: vi.fn().mockRejectedValue(new Error('Cannot delete')),
    });
    renderModal({ item: makeDishItem(), service });

    await user.click(screen.getByTestId('edit-more-actions-btn'));
    await user.click(screen.getByTestId('delete-item-btn'));
    await user.click(screen.getByTestId('delete-item-confirm'));

    await waitFor(() => {
      expect(screen.getByText(/Cannot delete/i)).toBeInTheDocument();
    });
  });
});

describe('EditModal — close behaviour', () => {
  it('calls onClose when cancel button is clicked', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.click(screen.getByTestId('edit-cancel-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when backdrop is clicked', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.click(screen.getByTestId('edit-modal-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EditModal — image actions', () => {
  it('calls removeMenuItemImage and clears thumbnail on remove', async () => {
    const user = userEvent.setup();
    const service = makeService({
      removeMenuItemImage: vi.fn().mockResolvedValue(undefined),
    });
    renderModal({
      item: makeDishItem({ thumbnail_url: 'https://cdn.example.com/original.jpg' }),
      service,
    });

    const removeBtn = screen.getByTestId('edit-remove-image-btn');
    await user.click(removeBtn);

    await waitFor(() => {
      expect(screen.getByTestId('no-image-warning')).toBeInTheDocument();
    });
    expect(service.removeMenuItemImage).toHaveBeenCalledWith('item-1');
  });

  it('shows no-image-warning when item has no thumbnail', () => {
    renderModal({ item: makeDishItem({ thumbnail_url: null }) });
    expect(screen.getByTestId('no-image-warning')).toBeInTheDocument();
  });
});


// ── Deferred dish association tests (new addon creation) ──────────────────────

describe('EditModal — deferred dish association for new addons', () => {
  const dishA = makeDishItem({ id: 'dish-a', name: 'Caesar Salad' });
  const dishB = makeDishItem({ id: 'dish-b', name: 'Margherita Pizza' });
  const draftAddon = makeAddonItem({ id: '__draft__1234', name: '' });

  function makeSaveNewItem(createdId = 'real-addon-id') {
    return vi.fn().mockImplementation(async (data: Record<string, unknown>) => ({
      id: createdId,
      name: data.name,
      description: data.description ?? null,
      price: data.price ?? 0,
      item_type: 'addon',
      food_tags: {},
      thumbnail_url: null,
    }));
  }

  it('shows only Food Tags when creating a new add-on — no Dishes tab or dish-selection surface (change H)', () => {
    renderModal({
      item: draftAddon,
      isNewItem: true,
      forceAddon: true,
      allItems: [dishA, dishB],
      onSaveNewItem: makeSaveNewItem(),
    });

    // Change H (2026-07-18): a new add-on / modifier-option editor is Food-Tags-
    // only — the Dishes tab and its dish-selection surface are removed DURING
    // creation. Dishes are linked afterward from a dish's Groupings → Add member
    // picker, or seeded via preselectedDishIds (flushed on save — next test).
    expect(screen.queryByTestId('tab-dishes')).toBeNull();
    expect(screen.queryByTestId('select-dish-dish-a')).toBeNull();
    expect(screen.queryByTestId('add-selected-dishes')).toBeNull();
  });

  it('flushes preselectedDishIds with the real addon ID on save, deferring the API call until the addon exists', async () => {
    const user = userEvent.setup();
    const onSaveNewItem = makeSaveNewItem('real-addon-99');
    const service = makeService();
    const onComplete = vi.fn();

    // With H, dishes can no longer be user-selected via a Dishes tab at creation;
    // they arrive via preselectedDishIds (e.g. creating an add-on from within a
    // dish's grouping picker). They MUST still defer — no association API call
    // until the addon is created — then flush with the REAL id.
    renderModal({
      item: draftAddon,
      isNewItem: true,
      forceAddon: true,
      allItems: [dishA, dishB],
      preselectedDishIds: ['dish-a', 'dish-b'],
      onSaveNewItem,
      service,
      onComplete,
    });

    // Deferred: nothing persisted before save.
    expect(service.updateItemModifiers).not.toHaveBeenCalled();

    // Fill required name + price, then save.
    typeInto(screen.getByTestId('edit-name-input'), 'Truffle Oil');
    await user.type(screen.getByTestId('edit-price-input'), '3');
    await user.click(screen.getByTestId('edit-save-btn'));

    // The addon is created first...
    await waitFor(() => {
      expect(onSaveNewItem).toHaveBeenCalledTimes(1);
    });

    // ...then each preselected dish is associated using the REAL addon id
    // ('real-addon-99'), not the draft id.
    await waitFor(() => {
      expect(service.updateItemModifiers).toHaveBeenCalledTimes(2);
    });

    const calls = (service.updateItemModifiers as ReturnType<typeof vi.fn>).mock.calls;
    const dishIds = calls.map((c) => c[0]).sort();
    expect(dishIds).toEqual(['dish-a', 'dish-b']);
    for (const call of calls) {
      const addons = call[1].addons;
      expect(addons).toHaveLength(1);
      expect(addons[0].menu_item_id).toBe('real-addon-99');
    }

    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('does not flush dish associations when saving a new DISH (non-addon)', async () => {
    const user = userEvent.setup();
    const onSaveNewItem = vi.fn().mockResolvedValue({
      id: 'real-dish-1',
      name: 'New Dish',
      description: 'Desc',
      price: 15,
      item_type: 'dish',
      food_tags: {},
      thumbnail_url: null,
    });
    const service = makeService();

    renderModal({
      item: makeDishItem({ id: '__draft__5678', name: '' }),
      isNewItem: true,
      onSaveNewItem,
      service,
    });

    // Fill required fields for a dish
    const nameInput = screen.getByTestId('edit-name-input');
    typeInto(nameInput, 'New Dish');
    const descInput = screen.getByTestId('edit-description-input');
    await user.type(descInput, 'Desc');

    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => {
      expect(onSaveNewItem).toHaveBeenCalledTimes(1);
    });

    // No dish association calls for a dish item
    expect(service.updateItemModifiers).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// EditModal — canonical-vs-legacy allergen rendering
// ─────────────────────────────────────────────────────────────────────────────
// EditModal renders chips ONLY for FDA Big 9 canonical values. allergenSet
// is built verbatim from item.food_tags.allergens, so a legacy 'gluten'
// value sits in the set but no Gluten chip exists to display it. The Wheat
// chip's selected state therefore depends entirely on whether the SQL
// backfill (database-init/handler.py 026) has remapped 'gluten' → 'wheat'
// in JSONB. These tests pin the rendering contract on both sides of the
// migration so a future refactor that "helpfully" remaps client-side would
// be caught by the failing canonical test.
// Dietary labels / allergens / spice live in the "Dietary & allergens" section
// (Owner Portal redesign, 2026-11-10); Basics is the default, so open it.
function renderDietary(opts: Parameters<typeof renderModal>[0]) {
  const r = renderModal(opts);
  fireEvent.click(screen.getByTestId('tab-dietary'));
  return r;
}

describe('EditModal — allergen chip rendering (canonical vs legacy)', () => {
  function makeItemWithAllergens(allergens: string[]): MenuItemDisplay {
    return makeDishItem({
      id: 'item-allergen-test',
      food_tags: { allergens } as MenuItemDisplay['food_tags'],
    });
  }

  function isChipSelected(testId: string): boolean {
    // DietaryMultiSelect renders selected state via inline style:
    //   fontWeight: 600 + background: selectedBg + color: '#fff'
    // We check fontWeight because background uses CSS vars in production
    // and is hard to assert across browsers; fontWeight is unambiguous.
    const el = screen.getByTestId(testId);
    return el.style.fontWeight === '600';
  }

  it('marks Wheat chip selected when food_tags.allergens=["wheat"] (post-canonical)', () => {
    renderDietary({
      item: makeItemWithAllergens(['wheat']),
      dietaryTagService: makeDietaryTagService(),
    });
    expect(isChipSelected('dietary-pill-allergen-wheat')).toBe(true);
    // Other FDA chips remain unselected.
    expect(isChipSelected('dietary-pill-allergen-dairy')).toBe(false);
    expect(isChipSelected('dietary-pill-allergen-peanuts')).toBe(false);
  });

  it('does NOT mark Wheat chip selected when food_tags.allergens=["gluten"] (legacy)', () => {
    // Pre-canonicalization JSONB still has the alias 'gluten'. No Gluten
    // chip exists in the FDA Big 9 set, so the value is dropped on render
    // — Wheat is NOT auto-selected. This is the user-reported bug state
    // that the SQL backfill resolves; the test is a regression guard.
    renderDietary({
      item: makeItemWithAllergens(['gluten']),
      dietaryTagService: makeDietaryTagService(),
    });
    expect(isChipSelected('dietary-pill-allergen-wheat')).toBe(false);
    // No chip exists for the legacy 'gluten' value.
    expect(screen.queryByTestId('dietary-pill-allergen-gluten')).toBeNull();
  });

  it('renders no chips for any non-FDA value (made-up, nuts, milk-aliases)', () => {
    renderDietary({
      item: makeItemWithAllergens(['gluten', 'milk', 'nuts', 'made-up']),
      dietaryTagService: makeDietaryTagService(),
    });
    // Only the 9 canonical FDA chips render — no rogue chip for any
    // of the non-canonical values. The aliases live in allergenSet but
    // since DietaryMultiSelect iterates only over FDA_BIG_9_ALLERGENS,
    // they're invisible.
    for (const legacy of ['gluten', 'milk', 'nuts', 'made-up']) {
      expect(screen.queryByTestId(`dietary-pill-allergen-${legacy}`)).toBeNull();
    }
    // None of the FDA chips should be auto-selected from the aliases —
    // EditModal does not client-side remap, by design (backend is the
    // single source of truth for canonicalization).
    for (const fda of ['dairy', 'eggs', 'fish', 'shellfish', 'tree-nuts',
                       'peanuts', 'wheat', 'soy', 'sesame']) {
      expect(isChipSelected(`dietary-pill-allergen-${fda}`)).toBe(false);
    }
  });

  it('shows Wheat + Dairy as selected when food_tags.allergens=["wheat","dairy"]', () => {
    renderDietary({
      item: makeItemWithAllergens(['wheat', 'dairy']),
      dietaryTagService: makeDietaryTagService(),
    });
    expect(isChipSelected('dietary-pill-allergen-wheat')).toBe(true);
    expect(isChipSelected('dietary-pill-allergen-dairy')).toBe(true);
    expect(isChipSelected('dietary-pill-allergen-eggs')).toBe(false);
  });

  it('renders zero selected chips when food_tags.allergens is empty', () => {
    renderDietary({
      item: makeItemWithAllergens([]),
      dietaryTagService: makeDietaryTagService(),
    });
    for (const fda of ['dairy', 'eggs', 'fish', 'shellfish', 'tree-nuts',
                       'peanuts', 'wheat', 'soy', 'sesame']) {
      expect(isChipSelected(`dietary-pill-allergen-${fda}`)).toBe(false);
    }
  });
});

describe('EditModal — deferred dietary/allergen tags for new dish items', () => {
  const draftDish = (): MenuItemDisplay =>
    makeDishItem({ id: '__draft__', name: '', description: '', category: 'Uncategorized' });

  function makeSaveNewItem(realId = 'real-dish-1') {
    return vi.fn(async (data: { name: string; description: string; category: string; food_tags: Record<string, unknown>; item_type: 'dish' | 'addon'; price?: number | null }) => {
      const created: MenuItemDisplay = {
        ...makeDishItem(),
        id: realId,
        name: data.name,
        description: data.description,
        category: data.category,
        food_tags: data.food_tags,
      };
      return created;
    });
  }

  it('renders Allergens + Dietary Restrictions sections for new dish items', () => {
    renderDietary({
      item: draftDish(),
      isNewItem: true,
      onSaveNewItem: makeSaveNewItem(),
      dietaryTagService: makeDietaryTagService(),
    });
    expect(screen.getByTestId('dietary-section-allergen')).toBeInTheDocument();
    expect(screen.getByTestId('dietary-section-dietary')).toBeInTheDocument();
  });

  it('does NOT call dietaryTagService.setItemTags while toggling pills on a draft', async () => {
    const dietary = makeDietaryTagService();
    renderDietary({
      item: draftDish(),
      isNewItem: true,
      onSaveNewItem: makeSaveNewItem(),
      dietaryTagService: dietary,
    });
    fireEvent.click(screen.getByTestId('dietary-pill-allergen-peanuts'));
    fireEvent.click(screen.getByTestId('dietary-pill-dietary-vegan'));
    // No backend writes — drafts hold selections in local state until save
    expect(dietary.setItemTags).not.toHaveBeenCalled();
  });

  it('flushes draft allergen + dietary selections via setItemTags with the real id on save', async () => {
    const user = userEvent.setup();
    const dietary = makeDietaryTagService();
    const onSaveNewItem = makeSaveNewItem('real-dish-42');

    renderDietary({
      item: draftDish(),
      isNewItem: true,
      onSaveNewItem,
      dietaryTagService: dietary,
    });

    // Pick one allergen + one dietary
    fireEvent.click(screen.getByTestId('dietary-pill-allergen-peanuts'));
    fireEvent.click(screen.getByTestId('dietary-pill-dietary-vegan'));

    // Fill the required dish fields (on Basics), then save
    fireEvent.click(screen.getByTestId('tab-food_tags'));
    typeInto(screen.getByTestId('edit-name-input'), 'Pad Thai');
    typeInto(screen.getByTestId('edit-description-input'), 'Rice noodles, peanuts, lime');
    await user.click(screen.getByTestId('edit-save-btn'));

    await waitFor(() => {
      expect(onSaveNewItem).toHaveBeenCalledTimes(1);
    });

    // Both draft selections flushed against the real DB id via setItemTags
    // (PR 3 of allergens/dietary consolidation: single PATCH replaces the
    // per-tag addTag loop). The flush follows the awaited create, so wait.
    await waitFor(() => expect(dietary.setItemTags).toHaveBeenCalledWith('rest-1', 'real-dish-42', {
      allergens: ['peanuts'],
      dietary: ['vegan'],
    }));
  });
});


// Avi 2026-12-18 — "not set" (no allergen list: guests' allergy filters hide the
// item) vs N/A ("no allergens", an empty list). New items start not set.
describe('EditModal — allergens not set vs N/A (no allergens)', () => {
  const naPressed = () => screen.getByTestId('dietary-pill-allergen-na').getAttribute('aria-pressed');

  it('an item with no allergen list says "Not set" and N/A is NOT active', () => {
    renderDietary({
      item: makeDishItem({ id: 'not-set', food_tags: { dietary: [] } as MenuItemDisplay['food_tags'] }),
      dietaryTagService: makeDietaryTagService(),
    });
    expect(screen.getByTestId('dietary-not-set-allergen')).toHaveTextContent(/not set/i);
    expect(naPressed()).toBe('false');
  });

  it('an empty list (owner said no allergens) shows N/A active and no "Not set"', () => {
    renderDietary({
      item: makeDishItem({ id: 'none', food_tags: { allergens: [] } as MenuItemDisplay['food_tags'] }),
      dietaryTagService: makeDietaryTagService(),
    });
    expect(screen.queryByTestId('dietary-not-set-allergen')).toBeNull();
    expect(naPressed()).toBe('true');
  });

  it('clicking N/A on a not-set item saves [] and clears "Not set"', async () => {
    const dietary = makeDietaryTagService();
    renderDietary({
      item: makeDishItem({ id: 'not-set-2', food_tags: {} as MenuItemDisplay['food_tags'] }),
      dietaryTagService: dietary,
    });
    fireEvent.click(screen.getByTestId('dietary-pill-allergen-na'));
    await waitFor(() => expect(dietary.setItemTags).toHaveBeenCalledWith('rest-1', 'not-set-2', { allergens: [] }));
    expect(screen.queryByTestId('dietary-not-set-allergen')).toBeNull();
    expect(naPressed()).toBe('true');
  });

  it('a failed N/A save puts "Not set" back', async () => {
    const dietary = makeDietaryTagService({ setItemTags: vi.fn().mockRejectedValue(new Error('boom')) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderDietary({
      item: makeDishItem({ id: 'not-set-3', food_tags: {} as MenuItemDisplay['food_tags'] }),
      dietaryTagService: dietary,
    });
    fireEvent.click(screen.getByTestId('dietary-pill-allergen-na'));
    await waitFor(() => expect(screen.getByTestId('dietary-not-set-allergen')).toBeInTheDocument());
  });

  describe('new item', () => {
    const draft = (): MenuItemDisplay =>
      makeDishItem({ id: '__draft__', name: '', description: '', category: 'Uncategorized', food_tags: {} as MenuItemDisplay['food_tags'] });
    const saveNew = (id: string) => vi.fn(async (data: { name: string; description: string; category: string; food_tags: Record<string, unknown>; item_type: 'dish' | 'addon'; price?: number | null }) => ({
      ...makeDishItem(), id, name: data.name, description: data.description, category: data.category, food_tags: data.food_tags,
    }) as MenuItemDisplay);
    async function fillAndSave() {
      const user = userEvent.setup();
      fireEvent.click(screen.getByTestId('tab-food_tags'));
      typeInto(screen.getByTestId('edit-name-input'), 'Lamb shank');
      typeInto(screen.getByTestId('edit-description-input'), 'Slow braised');
      await user.click(screen.getByTestId('edit-save-btn'));
    }

    it('starts "Not set"; saving without picking anything sends no allergens (stays not set)', async () => {
      const dietary = makeDietaryTagService();
      const onSaveNewItem = saveNew('real-1');
      renderDietary({ item: draft(), isNewItem: true, onSaveNewItem, dietaryTagService: dietary });
      expect(screen.getByTestId('dietary-not-set-allergen')).toBeInTheDocument();
      expect(naPressed()).toBe('false');
      await fillAndSave();
      await waitFor(() => expect(onSaveNewItem).toHaveBeenCalledTimes(1));
      expect(dietary.setItemTags).not.toHaveBeenCalled();
    });

    it('N/A on the new item is flushed as allergens [] (no allergens)', async () => {
      const dietary = makeDietaryTagService();
      renderDietary({ item: draft(), isNewItem: true, onSaveNewItem: saveNew('real-2'), dietaryTagService: dietary });
      fireEvent.click(screen.getByTestId('dietary-pill-allergen-na'));
      expect(naPressed()).toBe('true');
      expect(screen.queryByTestId('dietary-not-set-allergen')).toBeNull();
      await fillAndSave();
      await waitFor(() => expect(dietary.setItemTags).toHaveBeenCalledWith('rest-1', 'real-2', { allergens: [] }));
    });

    it('picking an allergen after N/A sends that allergen, not []', async () => {
      const dietary = makeDietaryTagService();
      renderDietary({ item: draft(), isNewItem: true, onSaveNewItem: saveNew('real-3'), dietaryTagService: dietary });
      fireEvent.click(screen.getByTestId('dietary-pill-allergen-na'));
      fireEvent.click(screen.getByTestId('dietary-pill-allergen-dairy'));
      expect(naPressed()).toBe('false');
      await fillAndSave();
      await waitFor(() => expect(dietary.setItemTags).toHaveBeenCalledWith('rest-1', 'real-3', { allergens: ['dairy'] }));
    });
  });
});

// ── Clone flow (Clone button + cloneMode + Save Copy rename gate) ────────

describe('EditModal — Clone flow', () => {
  it('renders Clone button when onCloneRequest is wired and item exists', () => {
    const onCloneRequest = vi.fn();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem()}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          onCloneRequest={onCloneRequest}
        />
      </MenuManagerServiceProvider>,
    );
    fireEvent.click(screen.getByTestId('edit-more-actions-btn'));
    expect(screen.getByTestId('edit-clone-btn')).toBeInTheDocument();
  });

  it('hides Clone button when onCloneRequest is not provided', () => {
    // More actions still opens (Hide / Delete) — Clone alone is absent.
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem()}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    fireEvent.click(screen.getByTestId('edit-more-actions-btn'));
    expect(screen.queryByTestId('edit-clone-btn')).not.toBeInTheDocument();
  });

  it('hides Clone button during create flow (isNewItem)', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem({ id: '' })}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          onCloneRequest={vi.fn()}
          isNewItem
          onSaveNewItem={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    expect(screen.queryByTestId('edit-clone-btn')).not.toBeInTheDocument();
  });

  it('hides Clone button when already in cloneMode', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={{ ...makeDishItem(), name: 'Grilled Chicken (Copy)' }}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          onCloneRequest={vi.fn()}
          cloneMode
          cloneSourceName="Grilled Chicken"
          sourceItemId="item-1"
          onCloneSave={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    expect(screen.queryByTestId('edit-clone-btn')).not.toBeInTheDocument();
  });

  it('clicking Clone fires onCloneRequest with the current item', async () => {
    const user = userEvent.setup();
    const onCloneRequest = vi.fn();
    const item = makeDishItem();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={item}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          onCloneRequest={onCloneRequest}
        />
      </MenuManagerServiceProvider>,
    );
    await user.click(screen.getByTestId('edit-more-actions-btn'));
    await user.click(screen.getByTestId('edit-clone-btn'));
    expect(onCloneRequest).toHaveBeenCalledTimes(1);
    expect(onCloneRequest).toHaveBeenCalledWith(item);
  });
});

describe('EditModal — cloneMode banner + Save Copy button', () => {
  it('renders the clone banner with the source name when cloneMode is true', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={{ ...makeDishItem(), name: 'Grilled Chicken (Copy)' }}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          cloneMode
          cloneSourceName="Grilled Chicken"
          sourceItemId="item-1"
          onCloneSave={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    const banner = screen.getByTestId('edit-clone-banner');
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).toContain('Grilled Chicken');
    expect(banner.textContent).toMatch(/rename/i);
  });

  it('replaces Save Changes with Save Copy when cloneMode is true', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={{ ...makeDishItem(), name: 'Grilled Chicken (Copy)' }}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          cloneMode
          cloneSourceName="Grilled Chicken"
          sourceItemId="item-1"
          onCloneSave={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    expect(screen.getByTestId('edit-clone-save-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('edit-save-btn')).not.toBeInTheDocument();
  });

  it('keeps Save Changes (not Save Copy) when cloneMode is false', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem()}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    expect(screen.getByTestId('edit-save-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('edit-clone-save-btn')).not.toBeInTheDocument();
  });
});

describe('EditModal — cloneMode name validation gate', () => {
  function renderClone(onCloneSave: ReturnType<typeof vi.fn>) {
    return render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={{ ...makeDishItem(), name: 'Grilled Chicken (Copy)' }}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          cloneMode
          cloneSourceName="Grilled Chicken"
          sourceItemId="item-1"
          onCloneSave={onCloneSave}
        />
      </MenuManagerServiceProvider>,
    );
  }

  it('initial seeded name ("(Copy)") blocks Save Copy with contains-copy helper', () => {
    renderClone(vi.fn());
    const saveBtn = screen.getByTestId('edit-clone-save-btn') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    const helper = screen.getByTestId('edit-name-error');
    expect(helper.textContent).toMatch(/cannot contain ['"]Copy['"]/i);
  });

  it('clearing the name shows the empty helper and keeps Save Copy disabled', async () => {
    const user = userEvent.setup();
    renderClone(vi.fn());
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    await user.clear(input);
    const helper = screen.getByTestId('edit-name-error');
    expect(helper.textContent).toMatch(/name is required/i);
    expect((screen.getByTestId('edit-clone-save-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('typing the source name verbatim shows the unchanged helper', async () => {
    const user = userEvent.setup();
    renderClone(vi.fn());
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    setText(input, 'Grilled Chicken');
    const helper = screen.getByTestId('edit-name-error');
    expect(helper.textContent).toMatch(/must differ from the source/i);
    expect((screen.getByTestId('edit-clone-save-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('typing any "copy"-containing name (case-insensitive) is blocked', async () => {
    const user = userEvent.setup();
    renderClone(vi.fn());
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    setText(input, 'COPY of Foo');
    const helper = screen.getByTestId('edit-name-error');
    expect(helper.textContent).toMatch(/cannot contain ['"]Copy['"]/i);
    expect((screen.getByTestId('edit-clone-save-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('typing a unique name unrelated to source enables Save Copy', async () => {
    const user = userEvent.setup();
    renderClone(vi.fn());
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    setText(input, 'Spicy Grilled Chicken');
    expect(screen.queryByTestId('edit-name-error')).not.toBeInTheDocument();
    expect((screen.getByTestId('edit-clone-save-btn') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('EditModal — cloneMode Save Copy round-trip', () => {
  it('successful onCloneSave calls onComplete with the new id+name and closes the modal', async () => {
    const user = userEvent.setup();
    const onCloneSave = vi.fn().mockResolvedValue({
      id: 'new-1',
      name: 'Spicy Grilled Chicken',
      restaurant_id: 'rest-1',
      item_type: 'dish',
      source_id: 'item-1',
    });
    const onComplete = vi.fn();
    const onClose = vi.fn();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={{ ...makeDishItem(), name: 'Grilled Chicken (Copy)' }}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={onClose}
          onComplete={onComplete}
          cloneMode
          cloneSourceName="Grilled Chicken"
          sourceItemId="item-1"
          onCloneSave={onCloneSave}
        />
      </MenuManagerServiceProvider>,
    );
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    setText(input, 'Spicy Grilled Chicken');
    await user.click(screen.getByTestId('edit-clone-save-btn'));

    await waitFor(() => expect(onCloneSave).toHaveBeenCalledTimes(1));
    expect(onCloneSave).toHaveBeenCalledWith('item-1', 'Spicy Grilled Chicken');
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
      id: 'new-1',
      name: 'Spicy Grilled Chicken',
      item_type: 'dish',
    }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('failed onCloneSave surfaces the error in the clone-error banner without closing', async () => {
    const user = userEvent.setup();
    const onCloneSave = vi.fn().mockRejectedValue(new Error('Server said no'));
    const onComplete = vi.fn();
    const onClose = vi.fn();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={{ ...makeDishItem(), name: 'Grilled Chicken (Copy)' }}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={onClose}
          onComplete={onComplete}
          cloneMode
          cloneSourceName="Grilled Chicken"
          sourceItemId="item-1"
          onCloneSave={onCloneSave}
        />
      </MenuManagerServiceProvider>,
    );
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    setText(input, 'Spicy Grilled Chicken');
    await user.click(screen.getByTestId('edit-clone-save-btn'));

    const banner = await screen.findByTestId('edit-clone-error');
    expect(banner.textContent).toContain('Server said no');
    expect(onComplete).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('EditModal — new-item immediate name validation (red border + helper)', () => {
  it('shows "Name is required" helper as soon as the input is empty on a new item', async () => {
    const user = userEvent.setup();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem({ id: '', name: '' })}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={vi.fn()}
          onComplete={vi.fn()}
          isNewItem
          onSaveNewItem={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    // No save click required — empty-name helper appears immediately.
    const helper = screen.getByTestId('edit-name-error');
    expect(helper.textContent).toMatch(/name is required/i);
    // Typing then clearing again should keep the helper visible.
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    await user.type(input, 'X');
    expect(screen.queryByTestId('edit-name-error')).not.toBeInTheDocument();
    await user.clear(input);
    expect(screen.getByTestId('edit-name-error').textContent).toMatch(/name is required/i);
  });

  it('does NOT show the helper on an existing-item edit until Save is clicked', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem()}
          restaurantId="rest-1"
          menus={[]}
          allItems={[]}
          onClose={onClose}
          onComplete={vi.fn()}
        />
      </MenuManagerServiceProvider>,
    );
    // Edit-mode pre-fills name = "Grilled Chicken" so no helper at rest.
    expect(screen.queryByTestId('edit-name-error')).not.toBeInTheDocument();
    // Clear the name to simulate accidental blank — STILL no helper until
    // the owner attempts to Save (preserving the existing UX for edits).
    const input = screen.getByTestId('edit-name-input') as HTMLInputElement;
    await user.clear(input);
    expect(screen.queryByTestId('edit-name-error')).not.toBeInTheDocument();
  });
});

// ===========================================================================
// PDD 2026-05-26 — is_byo (Build-Your-Own) toggle
// ===========================================================================
// The BYO toggle gates whether the recommender bypasses Stage 0 dietary/
// allergen filtering on the dish's own tags. Hidden for add-ons (an add-on
// itself cannot be BYO). Disabled when the dish has zero groupings (the
// API enforces the same hard-block: BYO_REQUIRES_GROUPINGS). Mobile-
// friendly: visible inline hint beneath the disabled toggle, not just a
// tooltip (UX-Reviewer Plan v2 tactical condition).
//
// Companion backend pins:
//   qrate-core/backend/lambdas/api/tests/test_owner_food_items_byo.py
describe('EditModal — is_byo toggle (PDD 2026-05-26)', () => {
  it('renders the BYO toggle on a non-addon dish', () => {
    renderModal({ item: makeDishItem(), groupingsCount: 2 });
    expect(screen.getByTestId('byo-toggle')).toBeInTheDocument();
  });

  it('hides the BYO toggle on add-ons', () => {
    renderModal({ item: makeAddonItem(), groupingsCount: 2 });
    expect(screen.queryByTestId('byo-toggle')).not.toBeInTheDocument();
  });

  it('initialises ON when item.is_byo is true', () => {
    renderModal({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      item: makeDishItem({ is_byo: true } as any),
      groupingsCount: 2,
    });
    expect(screen.getByTestId('byo-toggle').getAttribute('aria-checked')).toBe('true');
  });

  it('initialises OFF when item.is_byo is undefined (legacy row)', () => {
    renderModal({ item: makeDishItem(), groupingsCount: 2 });
    expect(screen.getByTestId('byo-toggle').getAttribute('aria-checked')).toBe('false');
  });

  it('disables the toggle when groupingsCount is 0 and shows the inline hint', () => {
    renderModal({ item: makeDishItem(), groupingsCount: 0 });
    const toggle = screen.getByTestId('byo-toggle');
    expect(toggle.getAttribute('disabled')).not.toBeNull();
    expect(toggle.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('byo-disabled-hint')).toBeInTheDocument();
  });

  it('disables the toggle when groupingsCount is undefined (safety default)', () => {
    renderModal({ item: makeDishItem() });
    const toggle = screen.getByTestId('byo-toggle');
    expect(toggle.getAttribute('disabled')).not.toBeNull();
    expect(screen.getByTestId('byo-disabled-hint')).toBeInTheDocument();
  });

  it('enables the toggle when groupingsCount > 0 (no hint)', () => {
    renderModal({ item: makeDishItem(), groupingsCount: 3 });
    expect(screen.getByTestId('byo-toggle').getAttribute('disabled')).toBeNull();
    expect(screen.queryByTestId('byo-disabled-hint')).not.toBeInTheDocument();
  });

  it('save payload includes is_byo for dishes', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({ item: makeDishItem(), service, groupingsCount: 2 });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates).toHaveProperty('is_byo');
    expect(updates.is_byo).toBe(false);
  });

  it('save payload omits is_byo for add-ons', async () => {
    const user = userEvent.setup();
    const saved = makeAddonItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({ item: makeAddonItem(), service, groupingsCount: 0 });

    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates).not.toHaveProperty('is_byo');
  });

  it('toggling the switch flips is_byo on the save payload', async () => {
    const user = userEvent.setup();
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    renderModal({ item: makeDishItem(), service, groupingsCount: 2 });

    await user.click(screen.getByTestId('byo-toggle'));
    await user.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItem).toHaveBeenCalled();
    });
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.is_byo).toBe(true);
  });
});

// v5.2 (Menu workspace handoff, Avi 2026-11-16): the owner (v5) shell drops
// "Build your own" from Edit item. The stored is_byo is left untouched, so the
// save payload omits the key. The classic shell (admin) keeps both — pinned
// by the describe above.
describe('EditModal — v5 shell: Build your own removed (v5.2)', () => {
  function renderV5(item: MenuItemDisplay, service = makeService()) {
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell="v5" item={item} restaurantId="rest-1" menus={[]} allItems={[]} groupingsCount={2}
          onClose={vi.fn()} onComplete={vi.fn()} />
      </MenuManagerServiceProvider>,
    );
    return service;
  }

  it('shows no Build your own toggle (nor its dish-settings block)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    renderV5(makeDishItem({ is_byo: true } as any));
    expect(screen.queryByTestId('byo-toggle')).not.toBeInTheDocument();
    expect(screen.queryByTestId('edit-dish-settings')).not.toBeInTheDocument();
    expect(screen.queryByText(/Build your own/i)).not.toBeInTheDocument();
  });

  it('save payload has no is_byo, so a stored true stays true', async () => {
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    renderV5(makeDishItem({ is_byo: true } as any), service);
    fireEvent.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(service.updateMenuItem).toHaveBeenCalled());
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates).not.toHaveProperty('is_byo');
  });

  it('classic shell still shows the toggle and sends is_byo', async () => {
    const saved = makeDishItem();
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) });
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell="classic" item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]} groupingsCount={2}
          onClose={vi.fn()} onComplete={vi.fn()} />
      </MenuManagerServiceProvider>,
    );
    expect(screen.getByTestId('byo-toggle')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(service.updateMenuItem).toHaveBeenCalled());
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates).toHaveProperty('is_byo', false);
  });
});

describe('EditModal — effective dietary/allergen defaults + custom (2026-06-14)', () => {
  // The pill picker base is the per-restaurant EFFECTIVE canonical set
  // (canonical minus hidden) when the consumer passes dietaryDefaults/
  // allergenDefaults, merged with customDietary/customAllergens. This is what
  // keeps the Menu Builder drawer, the Food Items drawer, and the bulk panel
  // showing identical pills.

  it('hides a canonical dietary default the restaurant has hidden', () => {
    // Restaurant hid kosher + halal → dietaryDefaults excludes them.
    renderDietary({
      item: makeDishItem({ food_tags: { dietary: [] } as MenuItemDisplay['food_tags'] }),
      dietaryTagService: makeDietaryTagService(),
      dietaryDefaults: ['vegetarian', 'vegan', 'gluten-free'],
    });
    expect(screen.getByTestId('dietary-pill-dietary-vegetarian')).toBeTruthy();
    expect(screen.queryByTestId('dietary-pill-dietary-kosher')).toBeNull();
    expect(screen.queryByTestId('dietary-pill-dietary-halal')).toBeNull();
  });

  it('renders a custom dietary entry (e.g. jain) as a pickable pill', () => {
    renderDietary({
      item: makeDishItem({ food_tags: { dietary: [] } as MenuItemDisplay['food_tags'] }),
      dietaryTagService: makeDietaryTagService(),
      dietaryDefaults: ['vegetarian', 'vegan', 'gluten-free'],
      customDietary: ['jain'],
    });
    const jain = screen.getByTestId('dietary-pill-dietary-jain');
    expect(jain).toBeTruthy();
    // slug is title-cased for display
    expect(jain.textContent).toContain('Jain');
  });

  it('renders a custom allergen as a pickable pill alongside the FDA-9', () => {
    renderDietary({
      item: makeDishItem({ food_tags: { allergens: [] } as MenuItemDisplay['food_tags'] }),
      dietaryTagService: makeDietaryTagService(),
      customAllergens: ['msg'],
    });
    expect(screen.getByTestId('dietary-pill-allergen-sesame')).toBeTruthy(); // FDA-9 still there
    expect(screen.getByTestId('dietary-pill-allergen-msg')).toBeTruthy();    // custom appended
  });

  it('falls back to the hardcoded canonical 5 when no defaults prop is passed (waiter/admin)', () => {
    renderDietary({
      item: makeDishItem({ food_tags: { dietary: [] } as MenuItemDisplay['food_tags'] }),
      dietaryTagService: makeDietaryTagService(),
    });
    // All five canonical defaults render, including kosher/halal.
    for (const slug of ['vegetarian', 'vegan', 'gluten-free', 'kosher', 'halal']) {
      expect(screen.getByTestId(`dietary-pill-dietary-${slug}`)).toBeTruthy();
    }
  });
});

// ── Item type is context-driven — the Dishes/Add-ons toggle was REMOVED ──────
//
// The in-editor pill toggle (type-toggle*) was removed 2026-07-18 (change D): an
// item's type is fixed by the rail view it was created from (forceAddon /
// forceDish) or its stored item_type, and can no longer be flipped inline. These
// tests pin BOTH that the toggle is gone AND that the type is still derived
// correctly (an add-on hides the description field; a dish shows it).

describe('EditModal — item type is context-driven (no type toggle)', () => {
  it('renders no type toggle for an existing dish item, and shows the dish-only description field', () => {
    renderModal({ item: makeDishItem(), isNewItem: false });
    expect(screen.queryByTestId('type-toggle')).toBeNull();
    expect(screen.queryByTestId('type-toggle-dishes')).toBeNull();
    expect(screen.queryByTestId('type-toggle-addons')).toBeNull();
    // Dish → the description field renders (add-ons hide it).
    expect(screen.getByTestId('edit-description-input')).toBeTruthy();
  });

  it('renders no type toggle for an existing addon item, and derives add-on behaviour (no description field)', () => {
    renderModal({ item: makeAddonItem(), isNewItem: false });
    expect(screen.queryByTestId('type-toggle')).toBeNull();
    // Add-on → the description field is hidden (proves the type is derived from
    // item_type, not chosen via the removed toggle).
    expect(screen.queryByTestId('edit-description-input')).toBeNull();
  });

  it('renders no type toggle in new-item mode', () => {
    renderModal({ item: makeDishItem(), isNewItem: true });
    expect(screen.queryByTestId('type-toggle')).toBeNull();
  });

  it('renders no type toggle when forceAddon pins the type', () => {
    renderModal({ item: makeAddonItem(), isNewItem: false, forceAddon: true });
    expect(screen.queryByTestId('type-toggle')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Modifiers / Pairings split (2026-09-02)
// ---------------------------------------------------------------------------

describe('EditModal — Modifiers / Pairings tabs', () => {
  const groupingsSlot = <div data-testid="test-groupings-slot">modifiers</div>;
  const pairingsSlot = <div data-testid="test-pairings-slot">pairings</div>;

  it('labels the groupings tab "Modifiers", not "Groupings"', () => {
    renderModal({ item: makeDishItem({ id: 'd-1' }), groupingsSlot });
    expect(screen.getByTestId('tab-groupings')).toHaveTextContent('Modifiers');
    expect(screen.getByTestId('tab-groupings')).not.toHaveTextContent('Groupings');
  });

  it('keeps the tab ID as "groupings" so existing selectors survive the rename', () => {
    // The rename is cosmetic on purpose: E2E specs, canaries and the mobile
    // accordion's expanded-section state all key off `groupings`.
    renderModal({ item: makeDishItem({ id: 'd-2' }), groupingsSlot });
    expect(screen.getByTestId('tab-groupings')).toBeInTheDocument();
    expect(screen.queryByTestId('tab-modifiers')).not.toBeInTheDocument();
  });

  it('adds a Pairings tab when pairingsSlot is provided', () => {
    renderModal({ item: makeDishItem({ id: 'd-3' }), groupingsSlot, pairingsSlot });
    expect(screen.getByTestId('tab-pairings')).toHaveTextContent('Pairings');
  });

  it('omits the Pairings tab when pairingsSlot is absent', () => {
    // Consumers that have not split their slots keep the pre-split layout
    // rather than gaining an empty tab.
    renderModal({ item: makeDishItem({ id: 'd-4' }), groupingsSlot });
    expect(screen.queryByTestId('tab-pairings')).not.toBeInTheDocument();
  });

  it('renders Modifiers content first and swaps to Pairings content on click', async () => {
    const user = userEvent.setup();
    renderModal({ item: makeDishItem({ id: 'd-5' }), groupingsSlot, pairingsSlot });

    await user.click(screen.getByTestId('tab-groupings'));
    expect(screen.getByTestId('test-groupings-slot')).toBeInTheDocument();
    expect(screen.queryByTestId('test-pairings-slot')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('tab-pairings'));
    expect(screen.getByTestId('test-pairings-slot')).toBeInTheDocument();
    // The two surfaces are mutually exclusive — rendering both at once would
    // mount two GroupingsSections against the same dish and double every
    // list/reload request.
    expect(screen.queryByTestId('test-groupings-slot')).not.toBeInTheDocument();
  });

  it('does not offer Pairings without a Modifiers slot', () => {
    // Both slots are gated on the same "saved, non-addon dish" condition, so
    // pairings-without-modifiers should not arise; assert the tab list stays
    // coherent rather than growing an orphan tab.
    renderModal({ item: makeDishItem({ id: 'd-6' }), pairingsSlot });
    expect(screen.queryByTestId('tab-groupings')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-pairings')).not.toBeInTheDocument();
  });
});


// ---------------------------------------------------------------------------
// Modifier members can have pictures (2026-09-02)
// ---------------------------------------------------------------------------

describe('EditModal — add-on image panel', () => {
  it('renders the image panel for a DISH (unchanged behaviour)', () => {
    renderModal({ item: makeDishItem({ id: 'img-dish' }) });
    expect(screen.getByTestId('item-image-panel')).toBeInTheDocument();
  });

  it('renders the image panel for an ADD-ON', () => {
    // The panel used to live inside the `!isAddon` two-column section, so a
    // modifier member had no image UI at all — which is why a recommended
    // beer rendered as a card with no picture on the patron composition page.
    renderModal({ item: makeAddonItem({ id: 'img-addon' }) });
    expect(
      screen.getByTestId('item-image-panel'),
      'An add-on must be able to carry a picture — it is shown to diners as a ' +
      'recommendation card just like a dish.',
    ).toBeInTheDocument();
  });

  it('renders exactly ONE image panel in add-on mode', () => {
    // The panel is extracted to a single `imagePanel` value used by both
    // layouts. If a future edit re-inlines it into one branch while leaving
    // the shared reference in the other, both would mount and the second
    // upload control would silently fight the first.
    renderModal({ item: makeAddonItem({ id: 'img-addon-2' }) });
    expect(screen.getAllByTestId('item-image-panel')).toHaveLength(1);
  });

  it('renders exactly ONE image panel in dish mode', () => {
    renderModal({ item: makeDishItem({ id: 'img-dish-2' }) });
    expect(screen.getAllByTestId('item-image-panel')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Recipe tab (owner Kitchen Ops, 2026-10-18)
// ---------------------------------------------------------------------------

describe('EditModal — Recipe tab', () => {
  const groupingsSlot = <div data-testid="test-groupings-slot">modifiers</div>;
  const recipeSlot = <div data-testid="test-recipe-slot">recipe</div>;

  it('puts Recipe between Menu pricing and Advanced details when recipeSlot is provided', () => {
    renderModal({ item: makeDishItem({ id: 'r-1' }), groupingsSlot, recipeSlot });
    const tabs = Array.from(document.querySelectorAll('[data-testid^="tab-"]')).map(el => el.getAttribute('data-testid'));
    expect(tabs).toEqual(['tab-food_tags', 'tab-dietary', 'tab-groupings', 'tab-placements', 'tab-recipe', 'tab-advanced', 'tab-performance']);
    expect(screen.getByTestId('tab-recipe')).toHaveTextContent('Recipe');
  });

  it('renders the slot only on the Recipe tab', async () => {
    const user = userEvent.setup();
    renderModal({ item: makeDishItem({ id: 'r-2' }), groupingsSlot, recipeSlot });
    expect(screen.queryByTestId('test-recipe-slot')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('tab-recipe'));
    expect(screen.getByTestId('test-recipe-slot')).toBeInTheDocument();
  });

  it('has no Recipe tab without the slot, for a new item, or for an add-on', () => {
    renderModal({ item: makeDishItem({ id: 'r-3' }), groupingsSlot });
    expect(screen.queryByTestId('tab-recipe')).not.toBeInTheDocument();
    cleanup();
    renderModal({ item: makeDishItem({ id: 'r-4' }), isNewItem: true, recipeSlot });
    expect(screen.queryByTestId('tab-recipe')).not.toBeInTheDocument();
    cleanup();
    renderModal({ item: makeDishItem({ id: 'r-5' }), forceAddon: true, recipeSlot });
    expect(screen.queryByTestId('tab-recipe')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Owner Portal redesign (2026-11-10) — section rail, scope band, Menu pricing
// ---------------------------------------------------------------------------

describe('EditModal — section rail + scope band', () => {
  it('lists the design sections for a saved dish, retained tabs below the divider', () => {
    renderModal({
      item: makeDishItem({ menu_associations: [{ menu_id: 'm1', menu_name: 'Lunch', price: 10 }] as MenuItemDisplay['menu_associations'] }),
      groupingsSlot: <div>mods</div>,
      pairingsSlot: <div>pairs</div>,
      recipeSlot: <div>recipe</div>,
    });
    const rail = screen.getByTestId('edit-section-rail');
    const ids = Array.from(rail.querySelectorAll('[data-testid^="tab-"]')).map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual(['tab-food_tags', 'tab-dietary', 'tab-groupings', 'tab-placements', 'tab-pairings', 'tab-recipe', 'tab-advanced', 'tab-performance']);
    expect(screen.getByTestId('tab-food_tags')).toHaveTextContent('Basics');
    expect(screen.getByTestId('tab-placements')).toHaveTextContent('Menu pricing');
    expect(screen.getByTestId('tab-food_tags').getAttribute('aria-current')).toBe('page');
    expect(within(rail).getByRole('separator')).toBeInTheDocument();
  });

  it('header band says how many menus a shared item edit reaches', () => {
    renderModal({
      item: makeDishItem({
        menu_associations: [
          { menu_id: 'm1', menu_name: 'Lunch', price: 10 },
          { menu_id: 'm2', menu_name: 'Dinner', price: 12 },
          { menu_id: 'm3', menu_name: 'Bar', price: null },
        ] as MenuItemDisplay['menu_associations'],
      }),
    });
    expect(screen.getByTestId('edit-item-eyebrow')).toHaveTextContent('Edit item');
    expect(screen.getByTestId('edit-item-title')).toHaveTextContent('Grilled Chicken');
    expect(screen.getByTestId('edit-scope-pill')).toHaveTextContent('Shared item');
    expect(screen.getByTestId('edit-scope-line')).toHaveTextContent('Changes here update this item on all 3 menus it appears on.');
    // Basics → "On 3 menus · see menu pricing" jumps to Menu pricing.
    fireEvent.click(screen.getByTestId('edit-goto-pricing'));
    expect(screen.getByTestId('tab-placements').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('edit-scope-pill')).toHaveTextContent('Lunch menu only');
    expect(screen.getByTestId('edit-scope-line')).toHaveTextContent('Price, portion and promotion are set per menu.');
  });

  it('keeps Clone · Hide · Delete behind "More actions" on the footer', () => {
    renderModal({ item: makeDishItem() });
    expect(screen.queryByTestId('edit-more-actions-menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('edit-more-actions-btn'));
    expect(screen.getByTestId('edit-visibility-action')).toHaveTextContent('Hide from guests');
    fireEvent.click(screen.getByTestId('edit-visibility-action'));
    expect(screen.getByTestId('edit-active-toggle').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('edit-save-btn')).toHaveTextContent('Save shared item');
  });
});

describe('EditModal — Menu pricing section', () => {
  const placements = [
    { menu_id: 'm1', menu_name: 'Lunch', price: 47, category_name: 'Drinks', raw_categories: ['Beer (Bottle)'] },
    { menu_id: 'm2', menu_name: 'Dinner', price: 4, category_name: 'Drinks' },
    { menu_id: 'm3', menu_name: 'Bar', price: null },
  ] as unknown as MenuItemDisplay['menu_associations'];

  it('shows every placement on the right, the first one selected, and the review banner', () => {
    renderModal({ item: makeDishItem({ menu_associations: placements }) });
    fireEvent.click(screen.getByTestId('tab-placements'));
    expect(screen.getByTestId('placements-tab')).toBeInTheDocument();
    expect(screen.getByTestId('menu-pricing-row-m1').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('menu-pricing-row-m3')).toHaveTextContent('base');
    expect(screen.getByTestId('menu-pricing-divergence-banner'))
      .toHaveTextContent('Lunch is $43.00 higher than Dinner, and Bar has no price. Review before saving.');
    expect(screen.getByTestId('menu-pricing-path-m1')).toHaveTextContent('Lunch / Drinks / Beer (Bottle)');
    expect(screen.getByText('Saving changes Lunch only.')).toBeInTheDocument();
  });

  it('switches the editor, band and footer to the chosen menu', () => {
    renderModal({ item: makeDishItem({ menu_associations: placements }) });
    fireEvent.click(screen.getByTestId('tab-placements'));
    fireEvent.click(screen.getByTestId('menu-pricing-menu-m2'));
    expect(screen.getByTestId('placements-tab-row-m2')).toBeInTheDocument();
    expect(screen.queryByTestId('placements-tab-row-m1')).not.toBeInTheDocument();
    expect(screen.getByTestId('edit-scope-pill')).toHaveTextContent('Dinner menu only');
    expect(screen.getByTestId('placements-tab-remove-m2')).toHaveTextContent('Remove from Dinner');
    expect(screen.getByTestId('menu-pricing-save-btn')).toHaveTextContent('Save Dinner settings');
    expect((screen.getByTestId('placements-tab-price-m2') as HTMLInputElement).value).toBe('4');
  });

  it('commits a per-menu price on blur and flushes a pending edit from "Save <Menu> settings"', async () => {
    const user = userEvent.setup();
    const service = makeService({ updateMenuItemInMenu: vi.fn().mockResolvedValue([]) });
    renderModal({ item: makeDishItem({ menu_associations: placements }), service });
    fireEvent.click(screen.getByTestId('tab-placements'));
    const price = screen.getByTestId('placements-tab-price-m1') as HTMLInputElement;
    await user.clear(price);
    await user.type(price, '18.75');
    fireEvent.click(screen.getByTestId('menu-pricing-save-btn'));
    await waitFor(() => {
      expect(service.updateMenuItemInMenu).toHaveBeenCalledWith('item-1', 'm1', { price: 18.75 });
    });
    expect(screen.getByTestId('menu-pricing-saved-note')).toHaveTextContent('Saved to Lunch.');
  });

  it('"Remove from <Menu>" unpublishes and drops the row', async () => {
    const service = makeService({ removeItemFromMenu: vi.fn().mockResolvedValue([]) });
    renderModal({ item: makeDishItem({ menu_associations: placements }), service });
    fireEvent.click(screen.getByTestId('tab-placements'));
    fireEvent.click(screen.getByTestId('placements-tab-remove-m1'));
    await waitFor(() => {
      expect(service.removeItemFromMenu).toHaveBeenCalledWith('item-1', 'm1');
    });
    expect(screen.queryByTestId('menu-pricing-row-m1')).not.toBeInTheDocument();
    // The next placement takes over the editor.
    expect(screen.getByTestId('placements-tab-row-m2')).toBeInTheDocument();
  });

  it('shows the empty state when the item is on no menu', () => {
    renderModal({ item: makeDishItem({ menu_associations: [] }) });
    fireEvent.click(screen.getByTestId('tab-placements'));
    expect(screen.getByTestId('placements-tab-empty')).toBeInTheDocument();
    expect(screen.getByTestId('edit-scope-pill')).toHaveTextContent('Not on any menu');
  });
});

// ── App-Doc selectors (checklist G6) + save-in-flight exit lock (G4) ─────────

describe('EditModal — App-Doc selectors are mounted', () => {
  const assoc = {
    menu_id: 'm1',
    menu_name: 'Dinner',
    category_name: 'Entrees',
    canonical_categories: ['Entrees'],
    raw_categories: [],
    price: null,
    boost_level: null,
    chefs_special: false,
    portion_type: 'single',
    portion_serves: null,
  };

  function renderWithPlacement(extra: Partial<React.ComponentProps<typeof EditModal>> = {}) {
    const onClose = vi.fn();
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal
          item={makeDishItem({ menu_associations: [assoc] } as unknown as Partial<MenuItemDisplay>)}
          restaurantId="rest-1"
          menus={[makeMenu('m1', 'Dinner')]}
          allItems={[]}
          onClose={onClose}
          onComplete={vi.fn()}
          getMenuHref={(menuId, itemId) => `/owner/menu?menuId=${menuId}&scrollToItemId=${itemId}`}
          {...extra}
        />
      </MenuManagerServiceProvider>,
    );
    return { onClose };
  }

  it('edit-close-btn (header ×) closes the editor', () => {
    const { onClose } = renderWithPlacement();
    fireEvent.click(screen.getByTestId('edit-close-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('edit-goto-advanced inside the flavor accordion jumps to the Advanced details section', () => {
    renderWithPlacement();
    const accordion = screen.getByTestId('edit-flavor-accordion');
    if (accordion.getAttribute('aria-expanded') !== 'true') fireEvent.click(accordion);
    fireEvent.click(screen.getByTestId('edit-goto-advanced'));
    expect(screen.getByTestId('edit-item-modal').getAttribute('data-section')).toBe('advanced');
  });

  it('Menu pricing shows where the item appears, the Menu-builder link and the portion select per menu', () => {
    renderWithPlacement();
    fireEvent.click(screen.getByTestId('tab-placements'));
    expect(screen.getByTestId('menu-pricing-appears')).toBeTruthy();
    const link = screen.getByTestId('placements-tab-menu-link-m1') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/owner/menu?menuId=m1&scrollToItemId=item-1');
    const portion = screen.getByTestId('placements-tab-portion-type-m1') as HTMLSelectElement;
    expect(portion.value).toBe('single');
    expect(portion.disabled).toBe(false);
  });

  it('the Menu-builder link is absent when the host passes no getMenuHref', () => {
    renderWithPlacement({ getMenuHref: undefined });
    fireEvent.click(screen.getByTestId('tab-placements'));
    expect(screen.getByTestId('menu-pricing-appears')).toBeTruthy();
    expect(screen.queryByTestId('placements-tab-menu-link-m1')).toBeNull();
  });

  it('edit-pairings-section renders only with both groupings and pairings slots (gate), under the Pairings tab', () => {
    renderWithPlacement({ groupingsSlot: <div>groups</div>, pairingsSlot: <div data-testid="pairings-body">pairs</div> });
    expect(screen.queryByTestId('edit-pairings-section')).toBeNull();
    fireEvent.click(screen.getByTestId('tab-pairings'));
    expect(screen.getByTestId('edit-pairings-section')).toBeTruthy();
    expect(screen.getByTestId('pairings-body')).toBeTruthy();
  });

  it('the Pairings tab is gated off without a groupings slot', () => {
    renderWithPlacement({ pairingsSlot: <div>pairs</div> });
    expect(screen.queryByTestId('tab-pairings')).toBeNull();
  });
});

describe('EditModal — exits are locked while a save is in flight (G4)', () => {
  it('× / Cancel are disabled, the backdrop is inert and onSavingChange reports the save', async () => {
    let resolveSave: (v: MenuItemDisplay) => void = () => {};
    const pending = new Promise<MenuItemDisplay>((res) => { resolveSave = res; });
    const service = makeService({ updateMenuItem: vi.fn().mockReturnValue(pending) } as Partial<MenuManagerService>);
    const onClose = vi.fn();
    const onSavingChange = vi.fn();
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]} onClose={onClose} onComplete={vi.fn()} onSavingChange={onSavingChange} />
      </MenuManagerServiceProvider>,
    );
    await waitFor(() => expect(onSavingChange).toHaveBeenLastCalledWith(false));

    fireEvent.click(screen.getByTestId('edit-save-btn'));
    const closeBtn = screen.getByTestId('edit-close-btn') as HTMLButtonElement;
    await waitFor(() => expect(closeBtn.disabled).toBe(true));
    await waitFor(() => expect(onSavingChange).toHaveBeenLastCalledWith(true));
    expect((screen.getByTestId('edit-cancel-btn') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(closeBtn);
    fireEvent.click(screen.getByTestId('edit-cancel-btn'));
    fireEvent.click(screen.getByTestId('edit-modal-backdrop'));
    expect(onClose).not.toHaveBeenCalled();

    resolveSave(makeDishItem({ name: 'Saved' }));
    await waitFor(() => expect(closeBtn.disabled).toBe(false));
    await waitFor(() => expect(onSavingChange).toHaveBeenLastCalledWith(false));
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EditModal — v5 shell (owner Menu workspace)', () => {
  function renderV5(extra: Partial<React.ComponentProps<typeof EditModal>> = {}, service = makeService()) {
    const onComplete = vi.fn();
    const onCloneRequest = vi.fn();
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell="v5" item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]}
          onClose={vi.fn()} onComplete={onComplete} onCloneRequest={onCloneRequest} {...extra} />
      </MenuManagerServiceProvider>,
    );
    return { onComplete, onCloneRequest, service };
  }

  it('no "Shared item" band, primary button reads "Save", Clone item + Delete item buttons, no More actions', () => {
    const { onCloneRequest } = renderV5();
    expect(screen.queryByTestId('edit-scope-band')).toBeNull();
    expect(screen.getByTestId('edit-save-btn')).toHaveTextContent(/^Save$/);
    expect(screen.queryByTestId('edit-more-actions-btn')).toBeNull();
    expect(screen.queryByTestId('edit-visibility-action')).toBeNull();
    fireEvent.click(screen.getByTestId('edit-clone-btn'));
    expect(onCloneRequest).toHaveBeenCalledWith(expect.objectContaining({ id: 'item-1' }));
    expect(screen.getByTestId('delete-item-btn')).toHaveTextContent('Delete item');
  });

  it('Delete item → inline "Delete <name> from your library?" with Delete / Keep; Save stays', async () => {
    const { service, onComplete } = renderV5();
    fireEvent.click(screen.getByTestId('delete-item-btn'));
    expect(screen.getByTestId('delete-item-confirm-bar')).toHaveTextContent('Delete Grilled Chicken from your library?');
    expect(screen.getByTestId('delete-item-cancel')).toHaveTextContent('Keep');
    expect(screen.queryByTestId('delete-item-btn')).toBeNull();
    expect(screen.getByTestId('edit-save-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('delete-item-cancel'));
    expect(screen.getByTestId('delete-item-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('delete-item-btn'));
    fireEvent.click(screen.getByTestId('delete-item-confirm'));
    await waitFor(() => expect(service.deleteMenuItem).toHaveBeenCalledWith('item-1'));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ _deleted: true }));
  });

  it('a new (unsaved) item has no Clone item / Delete item', () => {
    renderV5({ isNewItem: true, item: makeDishItem({ id: '' } as Partial<MenuItemDisplay>) });
    expect(screen.queryByTestId('edit-clone-btn')).toBeNull();
    expect(screen.queryByTestId('delete-item-btn')).toBeNull();
    expect(screen.getByTestId('edit-save-btn')).toHaveTextContent(/^Save$/);
  });

  it('the default (classic) shell is unchanged for other hosts', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]} onClose={vi.fn()} onComplete={vi.fn()} />
      </MenuManagerServiceProvider>,
    );
    expect(screen.getByTestId('edit-scope-band')).toBeInTheDocument();
    expect(screen.getByTestId('edit-more-actions-btn')).toBeInTheDocument();
    expect(screen.getByTestId('edit-save-btn')).toHaveTextContent('Save shared item');
  });
});

describe('EditModal — v5: a delete in flight locks every exit (G4)', () => {
  it('Save, Cancel, × and the host (onSavingChange) are locked until the DELETE settles', async () => {
    let resolveDelete: () => void = () => {};
    const service = makeService({ deleteMenuItem: vi.fn(() => new Promise<void>((r) => { resolveDelete = r; })) });
    const onSavingChange = vi.fn();
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell="v5" item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]}
          onClose={vi.fn()} onComplete={vi.fn()} onSavingChange={onSavingChange} />
      </MenuManagerServiceProvider>,
    );
    fireEvent.click(screen.getByTestId('delete-item-btn'));
    fireEvent.click(screen.getByTestId('delete-item-confirm'));
    await waitFor(() => expect(screen.getByTestId('edit-save-btn')).toBeDisabled());
    expect(screen.getByTestId('edit-cancel-btn')).toBeDisabled();
    expect(screen.getByTestId('edit-close-btn')).toBeDisabled();
    expect(onSavingChange).toHaveBeenLastCalledWith(true);
    resolveDelete();
    await waitFor(() => expect(service.deleteMenuItem).toHaveBeenCalled());
  });
});

describe('EditModal — v5: one write at a time', () => {
  it('Save is unavailable while the delete bar is open, so a save never starts alongside a delete', () => {
    render(
      <MenuManagerServiceProvider value={makeService()}>
        <EditModal shell="v5" item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]} onClose={vi.fn()} onComplete={vi.fn()} />
      </MenuManagerServiceProvider>,
    );
    fireEvent.click(screen.getByTestId('delete-item-btn'));
    expect(screen.getByTestId('edit-save-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('delete-item-cancel'));
    expect(screen.getByTestId('edit-save-btn')).not.toBeDisabled();
  });

  it('a failed DELETE unlocks every exit again and tells the host it is no longer busy', async () => {
    const service = makeService({ deleteMenuItem: vi.fn().mockRejectedValue(new Error('Cannot delete')) });
    const onSavingChange = vi.fn();
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell="v5" item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]}
          onClose={vi.fn()} onComplete={vi.fn()} onSavingChange={onSavingChange} />
      </MenuManagerServiceProvider>,
    );
    fireEvent.click(screen.getByTestId('delete-item-btn'));
    fireEvent.click(screen.getByTestId('delete-item-confirm'));
    await waitFor(() => expect(screen.getByTestId('delete-item-error')).toHaveTextContent('Cannot delete'));
    expect(screen.getByTestId('edit-cancel-btn')).not.toBeDisabled();
    expect(screen.getByTestId('edit-close-btn')).not.toBeDisabled();
    // onSavingChange is reported from an effect — wait for it, don't assume the same tick.
    await waitFor(() => expect(onSavingChange).toHaveBeenLastCalledWith(false));
    expect(screen.getByTestId('tab-food_tags')).not.toBeDisabled();
  });
});

describe('EditModal — v5 Basics', () => {
  function renderShell(shell: 'v5' | 'classic', extra: Partial<React.ComponentProps<typeof EditModal>> = {}, service = makeService()) {
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell={shell} item={makeDishItem()} restaurantId="rest-1" menus={[]} allItems={[]}
          onClose={vi.fn()} onComplete={vi.fn()} {...extra} />
      </MenuManagerServiceProvider>,
    );
    return service;
  }

  it('v5: Food / Beverage toggle beside Name, "Availability" heading, no read-only Item type', () => {
    renderShell('v5');
    expect(screen.getByTestId('edit-kind-food')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('edit-kind-beverage')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('edit-item-type')).toBeNull();
    expect(screen.getByText('Availability')).toBeInTheDocument();
  });

  it('classic: no kind toggle; the read-only Item type and the spice switches stay in Basics', () => {
    renderShell('classic');
    expect(screen.queryByTestId('edit-kind-toggle')).toBeNull();
    expect(screen.getByTestId('edit-item-type')).toBeInTheDocument();
    expect(screen.getByTestId('spice-modifier-toggle')).toBeInTheDocument();
  });

  it('v5: the spice switches live in Advanced details, not Basics', () => {
    renderShell('v5');
    expect(screen.queryByTestId('spice-modifier-toggle')).toBeNull();
    fireEvent.click(screen.getByTestId('tab-advanced'));
    expect(screen.getByTestId('edit-advanced-spice')).toBeInTheDocument();
    expect(screen.getByTestId('spice-modifier-toggle')).toBeInTheDocument();
  });

  it('v5: switching to Beverage moves the dish to the first beverage category and saves the course', async () => {
    const saved = makeDishItem();
    const service = renderShell('v5', {
      allItems: [makeDishItem({ id: 'x', category: 'Cocktails', canonical_category: 'Beverages' } as Partial<MenuItemDisplay>)],
    }, makeService({ updateMenuItem: vi.fn().mockResolvedValue(saved) }));
    fireEvent.click(screen.getByTestId('edit-kind-beverage'));
    expect(screen.getByTestId('edit-kind-beverage')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(service.updateMenuItem).toHaveBeenCalled());
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates).toMatchObject({ canonical_category: 'Beverages' });
  });

  it('v5 beverage: Alcoholic / Non-alcoholic wording; classic keeps Yes / No', () => {
    const bev = makeDishItem({ category: 'Cocktails', canonical_category: 'Beverages', food_tags: { beverage: { beverage_type: 'cocktail', alcoholic: true } } } as unknown as Partial<MenuItemDisplay>);
    renderShell('v5', { item: bev });
    const open = screen.queryByTestId('tab-beverage') ?? screen.queryByTestId('tab-food_tags');
    if (open) fireEvent.click(open);
    expect(screen.getByTestId('beverage-input-alcoholic-yes')).toHaveTextContent('Alcoholic');
    cleanup();
    renderShell('classic', { item: bev });
    const open2 = screen.queryByTestId('tab-beverage') ?? screen.queryByTestId('tab-food_tags');
    if (open2) fireEvent.click(open2);
    expect(screen.getByTestId('beverage-input-alcoholic-yes')).toHaveTextContent(/^Yes$/);
  });
});

describe('EditModal — v5 Basics: kind switch writes a real course', () => {
  function renderV5(item: MenuItemDisplay, allItems: MenuItemDisplay[], service = makeService()) {
    const onComplete = vi.fn();
    render(
      <MenuManagerServiceProvider value={service}>
        <EditModal shell="v5" item={item} restaurantId="rest-1" menus={[]} allItems={allItems} onClose={vi.fn()} onComplete={onComplete} />
      </MenuManagerServiceProvider>,
    );
    return { service, onComplete };
  }

  it('the kind toggle and the Availability block render (App-Doc selectors)', () => {
    renderV5(makeDishItem(), []);
    expect(screen.getByTestId('edit-kind-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('edit-availability')).toBeInTheDocument();
  });

  it('Beverage → Food with a first food label toCanonical cannot map saves "Entrees" (never "Mains"), and hands the host the new course', async () => {
    const bev = makeDishItem({ category: 'Cocktails', canonical_category: 'Beverages' } as Partial<MenuItemDisplay>);
    const service = makeService({ updateMenuItem: vi.fn().mockResolvedValue(bev) });
    const { onComplete } = renderV5(bev, [makeDishItem({ id: 'z', category: 'Aaa Chef Plates', canonical_category: 'Entrees' } as Partial<MenuItemDisplay>)], service);
    fireEvent.click(screen.getByTestId('edit-kind-food'));
    fireEvent.click(screen.getByTestId('edit-save-btn'));
    await waitFor(() => expect(service.updateMenuItem).toHaveBeenCalled());
    const [, updates] = (service.updateMenuItem as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(updates.canonical_category).toBe('Entrees');
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(onComplete.mock.calls[0][0].canonical_category).toBe('Entrees');
  });
});

// ---------------------------------------------------------------------------
// Menu pricing → per-menu Includes (v5, 2026-11-13: moved off the row chevron)
// ---------------------------------------------------------------------------

describe('EditModal — Includes on this menu (Menu pricing)', () => {
  const groupingsSlot = <div data-testid="test-groupings-slot">modifiers</div>;
  const assoc = (menu_id: string, menu_name: string) => ({
    menu_id, menu_name, price: 12, category_name: 'Entrees', canonical_categories: ['Entrees'], raw_categories: [],
    boost_level: null, chefs_special: false, portion_type: 'single', portion_serves: null,
  });

  it('renders the slot for the menu picked in Menu pricing', async () => {
    const user = userEvent.setup();
    const slot = vi.fn((menuId: string) => <div data-testid="test-includes">{menuId}</div>);
    renderModal({
      item: makeDishItem({ id: 'inc-1', menu_associations: [assoc('m-lunch', 'Lunch')] as never }),
      groupingsSlot,
      menuIncludesSlot: slot,
    });
    expect(screen.queryByTestId('edit-menu-includes')).toBeNull();
    await user.click(screen.getByTestId('tab-placements'));
    const section = await screen.findByTestId('edit-menu-includes');
    expect(section).toHaveAttribute('data-menu-id', 'm-lunch');
    expect(screen.getByTestId('test-includes')).toHaveTextContent('m-lunch');
  });

  it('no section for a drink — drinks have no Includes', async () => {
    const user = userEvent.setup();
    renderModal({
      item: makeDishItem({ id: 'inc-3', canonical_category: 'Beverages', canonical_categories: ['Beverages'], menu_associations: [assoc('m-lunch', 'Lunch')] as never }),
      groupingsSlot,
      menuIncludesSlot: () => <div data-testid="test-includes">x</div>,
    });
    await user.click(screen.getByTestId('tab-placements'));
    await screen.findByTestId('menu-pricing-row-m-lunch');
    expect(screen.queryByTestId('edit-menu-includes')).toBeNull();
  });

  it('no section without the slot', async () => {
    const user = userEvent.setup();
    renderModal({ item: makeDishItem({ id: 'inc-2', menu_associations: [assoc('m-lunch', 'Lunch')] as never }), groupingsSlot });
    await user.click(screen.getByTestId('tab-placements'));
    expect(screen.queryByTestId('edit-menu-includes')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// v5.1 — create a dietary label / allergen inline (Dietary & allergens)
// ---------------------------------------------------------------------------

describe('EditModal — "+ Dietary label" / "+ Allergen" inline create (v5.1)', () => {
  it('no create pill without onCreateLabel', () => {
    renderDietary({ item: makeDishItem({ id: 'nl-0' }), dietaryTagService: makeDietaryTagService() });
    expect(screen.queryByTestId('dietary-new-dietary')).toBeNull();
  });

  it('Enter creates the label and switches it on for this item', async () => {
    const dietary = makeDietaryTagService();
    const onCreateLabel = vi.fn().mockResolvedValue('low_sodium');
    renderDietary({ item: makeDishItem({ id: 'nl-1' }), dietaryTagService: dietary, onCreateLabel });
    fireEvent.click(screen.getByTestId('dietary-new-dietary'));
    const input = screen.getByTestId('dietary-new-input-dietary');
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: 'Low Sodium' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onCreateLabel).toHaveBeenCalledWith('dietary', 'Low Sodium'));
    await waitFor(() => expect(dietary.setItemTags).toHaveBeenCalledWith('rest-1', 'nl-1', { dietary: ['low_sodium'] }));
    await waitFor(() => expect(screen.queryByTestId('dietary-new-input-dietary')).toBeNull());
  });

  it('✓ saves an allergen; a duplicate (any case) or an empty name cannot be saved', async () => {
    const onCreateLabel = vi.fn().mockResolvedValue('sesame_seeds');
    renderDietary({ item: makeDishItem({ id: 'nl-2' }), dietaryTagService: makeDietaryTagService(), onCreateLabel });
    fireEvent.click(screen.getByTestId('dietary-new-allergen'));
    const save = screen.getByTestId('dietary-new-save-allergen');
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByTestId('dietary-new-input-allergen'), { target: { value: 'PEANUTS' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByTestId('dietary-new-input-allergen'), { target: { value: 'Sesame seeds' } });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(onCreateLabel).toHaveBeenCalledWith('allergen', 'Sesame seeds'));
  });

  it('a failed create keeps the pill open with the name, to try again', async () => {
    const onCreateLabel = vi.fn().mockRejectedValue(new Error('nope'));
    renderDietary({ item: makeDishItem({ id: 'nl-5' }), dietaryTagService: makeDietaryTagService(), onCreateLabel });
    fireEvent.click(screen.getByTestId('dietary-new-dietary'));
    fireEvent.change(screen.getByTestId('dietary-new-input-dietary'), { target: { value: 'Low FODMAP' } });
    fireEvent.click(screen.getByTestId('dietary-new-save-dietary'));
    await waitFor(() => expect(onCreateLabel).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('dietary-new-save-dietary')).not.toBeDisabled());
    expect(screen.getByTestId('dietary-new-input-dietary')).toHaveValue('Low FODMAP');
  });

  it('Esc cancels the pill only — the editor stays open', () => {
    const onClose = vi.fn();
    const onCreateLabel = vi.fn();
    renderDietary({ item: makeDishItem({ id: 'nl-3' }), dietaryTagService: makeDietaryTagService(), onCreateLabel, onClose });
    // The hosts close Edit item on an Esc that bubbles up to them — stand in
    // for one above the editor's root.
    const host = vi.fn();
    document.addEventListener('keydown', host);
    fireEvent.click(screen.getByTestId('dietary-new-dietary'));
    fireEvent.keyDown(screen.getByTestId('dietary-new-input-dietary'), { key: 'Escape' });
    document.removeEventListener('keydown', host);
    expect(host).not.toHaveBeenCalled();
    expect(screen.queryByTestId('dietary-new-input-dietary')).toBeNull();
    expect(screen.getByTestId('dietary-new-dietary')).toBeTruthy();
    // × cancels the same way.
    fireEvent.click(screen.getByTestId('dietary-new-dietary'));
    fireEvent.click(screen.getByTestId('dietary-new-cancel-dietary'));
    expect(screen.queryByTestId('dietary-new-input-dietary')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(onCreateLabel).not.toHaveBeenCalled();
  });

  it('on a new (unsaved) item the created label is selected locally, with no tag write', async () => {
    const dietary = makeDietaryTagService();
    const onCreateLabel = vi.fn().mockResolvedValue('vegan');
    renderDietary({
      item: makeDishItem({ id: 'temp-nl-4', name: '' }),
      isNewItem: true,
      onSaveNewItem: vi.fn().mockResolvedValue({ id: 'real-nl-4' }),
      dietaryTagService: dietary,
      onCreateLabel,
    });
    fireEvent.click(screen.getByTestId('dietary-new-dietary'));
    fireEvent.change(screen.getByTestId('dietary-new-input-dietary'), { target: { value: 'Plant based' } });
    fireEvent.keyDown(screen.getByTestId('dietary-new-input-dietary'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('dietary-pill-dietary-vegan')).toHaveAttribute('aria-pressed', 'true'));
    expect(dietary.setItemTags).not.toHaveBeenCalled();
  });
});
