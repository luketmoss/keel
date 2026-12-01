// #953 in the app: an estimate, a meal logged by its totals. The Add sheet's foot, the Estimate sheet (fields, the
// check line, validation, the close prompt), the entry row, editing and deleting, and where an estimate is kept out
// (Recent, select mode). The API's own rules are in apps-script/tests/log-estimate.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import App from '../App';
import type { FoodLogEntry, Food } from '../api/types';
import { _resetFoods } from '../library/foods-store';
import { _resetRecipes } from '../library/recipes-store';
import { _resetPlan } from '../plan/plan-store';
import { fakeApi } from '../test-api';
import { readGlobalCss, rule } from '../test-css';
import { toastAction, toastText } from '../ui/toast';
import { _resetEaten } from './eaten-store';
import { amountLine, entryName, isEstimate } from './format';
import { changesOf, checkLine, draftOf, emptyDraft, isDirty, isValid, problems } from './estimate';

const NOW = new Date(2026, 10, 2, 10, 0);
const TODAY = '2026-11-02';

function signIn() {
  localStorage.setItem('forage_user', JSON.stringify({ email: 'luke@example.com', name: 'Luke', picture: '' }));
  localStorage.setItem('forage_token', 'tok');
  localStorage.setItem('forage_token_expiry', String(Date.now() + 3_600_000));
}

async function settle() {
  for (let i = 0; i < 8; i++) await act(async () => {});
}

async function open() {
  window.history.replaceState(null, '', '/#/eaten');
  render(<App />);
  await settle();
}

const card = (slot: string) =>
  screen.getAllByTestId('meal-card').find((c) => c.querySelector('h2')!.textContent === slot)!;
const entriesIn = (slot: string) => within(card(slot)).queryAllByTestId('entry-row');

async function addTo(slot: string) {
  fireEvent.click(within(card(slot)).getByTestId('add-to-meal'));
  await settle();
  return screen.getByTestId('add-sheet');
}

const type = (id: string, value: string) => fireEvent.input(screen.getByTestId(id), { target: { value } });

function entry(over: Partial<FoodLogEntry>): FoodLogEntry {
  return {
    id: 'lg_1',
    date: TODAY,
    slot: 'Breakfast',
    food_id: '',
    recipe_id: '',
    qty: 1,
    unit: 'g',
    grams: null,
    kcal: null,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    partial: false,
    source: 'app',
    logged_at: '2026-11-02T15:00:00Z',
    created: 'x',
    updated: 'x',
    ...over,
  };
}

const ESTIMATE = entry({
  id: 'lg_est',
  slot: 'Dinner',
  name: 'Thanksgiving dinner',
  description: 'Turkey breast, stuffing, pie',
  unit: 'estimate',
  kcal: 1850,
  protein_g: 95,
  carbs_g: 190,
  fat_g: 78,
});

const YOGURT: Food = {
  id: 'fd_yog',
  name: 'Greek yogurt',
  kind: 'packaged',
  brand: '',
  category: '',
  kcal_100g: 61.2,
  protein_100g: 2.45,
  carbs_100g: 3.67,
  fat_100g: 0.16,
  servings_json: [{ name: 'cup', g: 245 }],
  source: 'manual',
  created: '',
  updated: '',
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  signIn();
  _resetEaten();
  _resetPlan();
  _resetRecipes();
  _resetFoods();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  toastText.value = null;
  toastAction.value = null;
});

describe('the rules, with no view', () => {
  const filled = () => {
    const d = emptyDraft();
    d.name = 'Pie';
    d.macros = { kcal: '300', protein_g: '5', carbs_g: '40', fat_g: '12' };
    return d;
  };

  it("says what is missing and wrong, in the design note's words", () => {
    const p = problems(emptyDraft());
    expect(p.name).toBe('Give it a name.');
    expect(p.macros).toEqual({
      kcal: 'Enter the calories.',
      protein_g: 'Enter the protein.',
      carbs_g: 'Enter the carbs.',
      fat_g: 'Enter the fat.',
    });
    const d = filled();
    d.name = '   ';
    d.macros.kcal = '-1';
    d.macros.protein_g = 'abc';
    d.macros.carbs_g = '100000';
    const q = problems(d);
    expect(q.name).toBe('Give it a name.');
    expect(q.macros).toEqual({
      kcal: 'Enter a number, 0 or more.',
      protein_g: 'Enter a number, 0 or more.',
      carbs_g: "That's more than 99,999.",
    });
  });

  it('allows 0 and the seven left blank', () => {
    const d = filled();
    d.macros = { kcal: '0', protein_g: '0', carbs_g: '0', fat_g: '0' };
    expect(isValid(problems(d))).toBe(true);
  });

  it("checks the seven against the four, with #756's messages", () => {
    const d = filled();
    d.extras.fiber_g = '41';
    d.extras.sugars_g = '41';
    d.extras.added_sugars_g = '45';
    d.extras.satfat_g = '10';
    d.extras.transfat_g = '5';
    d.extras.sodium_mg = '100001';
    d.extras.cholesterol_mg = '-3';
    expect(problems(d).extras).toEqual({
      satfat_g: 'Saturated and trans fat add up to more than fat.',
      cholesterol_mg: 'Enter a number, 0 or more.',
      sodium_mg: "That's more than 100,000 mg.",
      fiber_g: 'Fiber is more than carbs.',
      sugars_g: 'Sugars are more than carbs.',
      added_sugars_g: 'Added sugars are more than sugars.',
    });
  });

  it('the check line is 4 x protein + 4 x carbs + 9 x fat, with a second look past 15%', () => {
    const d = emptyDraft();
    expect(checkLine(d)).toBeNull();
    d.macros = { kcal: '1850', protein_g: '95', carbs_g: '190', fat_g: '78' };
    expect(checkLine(d)).toBe('The macros add up to about 1,842 kcal.');
    d.macros.kcal = '1000';
    expect(checkLine(d)).toBe('The macros add up to about 1,842 kcal. Worth a second look.');
    d.macros.kcal = '1600';
    expect(checkLine(d)).toBe('The macros add up to about 1,842 kcal. Worth a second look.');
    d.macros.kcal = '1650';
    expect(checkLine(d)).toBe('The macros add up to about 1,842 kcal.');
  });

  it('an edit sends only what changed, and null for a seven that was cleared', () => {
    const was = { ...ESTIMATE, fiber_g: 8 };
    const d = draftOf(was);
    expect(changesOf(d, was, 'Dinner')).toEqual({});
    d.macros.carbs_g = '175';
    d.extras.fiber_g = '';
    d.name = '  Dinner at Mom  ';
    expect(changesOf(d, was, 'Lunch')).toEqual({ slot: 'Lunch', name: 'Dinner at Mom', carbs_g: 175, fiber_g: null });
    expect(isDirty(d, draftOf(was))).toBe(true);
    expect(isDirty(draftOf(was), draftOf(was))).toBe(false);
  });

  it('names an estimate and gives its line two as Estimate', () => {
    expect(isEstimate(ESTIMATE)).toBe(true);
    expect(isEstimate(entry({ food_id: 'fd_yog', name: '' }))).toBe(false);
    expect(entryName(ESTIMATE, [], [])).toBe('Thanksgiving dinner');
    expect(amountLine(ESTIMATE)).toBe('Estimate');
  });
});

describe('logging an estimate from the Add sheet', () => {
  it('has Estimate a meal at the foot in every state, including no match', async () => {
    fakeApi().foods.push(YOGURT);
    await open();
    const sheet = await addTo('Dinner');
    expect(within(sheet).getByTestId('estimate-a-meal').textContent).toBe('Estimate a meal');
    fireEvent.input(within(sheet).getByTestId('add-search'), { target: { value: 'zzzz' } });
    expect(within(sheet).getByTestId('add-no-match')).toBeDefined();
    expect(within(sheet).getByTestId('estimate-a-meal')).toBeDefined();
  });

  it('opens the sheet titled for the meal, name focused, nothing typed disabled Log it', async () => {
    fakeApi();
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    const est = screen.getByTestId('estimate-sheet');
    expect(within(est).getByRole('heading', { name: 'Estimate for dinner' })).toBeDefined();
    expect(document.activeElement).toBe(within(est).getByTestId('est-name'));
    const save = within(est).getByTestId('estimate-save') as HTMLButtonElement;
    expect(save.textContent).toBe('Log it');
    expect(save.disabled).toBe(true);
    expect(within(est).getByTestId('est-check').textContent).toBe('');
    // More nutrients starts collapsed.
    expect(within(est).getByTestId('est-more').getAttribute('aria-expanded')).toBe('false');
    expect(within(est).queryByTestId('est-extras')).toBeNull();
    // The meal chips start on the meal it was opened from.
    expect(within(est).getByRole('button', { name: 'Dinner' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('logs it: one write, both sheets close, the row says Estimate, the toast offers Undo, the totals include it', async () => {
    const api = fakeApi();
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    type('est-name', '  Thanksgiving dinner ');
    type('est-description', 'Turkey breast, stuffing');
    type('est-kcal', '1850');
    type('est-protein_g', '95');
    type('est-carbs_g', '190');
    type('est-fat_g', '78');
    expect(screen.getByTestId('est-check').textContent).toBe('The macros add up to about 1,842 kcal.');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();

    const sent = api.calls('logEstimate');
    expect(sent).toHaveLength(1);
    expect(sent[0].payload).toMatchObject({
      date: TODAY,
      slot: 'Dinner',
      name: 'Thanksgiving dinner',
      description: 'Turkey breast, stuffing',
      kcal: 1850,
      protein_g: 95,
      carbs_g: 190,
      fat_g: 78,
    });
    expect(sent[0].payload.id).toMatch(/^lg_/);
    expect(api.calls('logMeal')).toHaveLength(0);
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
    expect(screen.queryByTestId('add-sheet')).toBeNull();

    const rows = entriesIn('Dinner');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Thanksgiving dinner');
    expect(within(rows[0]).getByTestId('estimate-tag').textContent).toBe('Estimate');
    expect(within(rows[0]).queryByTestId('amount-chip')).toBeNull();
    expect(rows[0].textContent).toContain('1,850');
    expect(within(rows[0]).getByTestId('entry-open').getAttribute('aria-label')).toBe(
      'Thanksgiving dinner, estimate, 1,850 kcal. Edit',
    );
    expect(rows[0].textContent).not.toMatch(/removed|No nutrition/i);
    expect(screen.getByTestId('day-kcal').textContent).toBe('1,850');
    expect(toastText.value).toBe('Logged Thanksgiving dinner to dinner');
    expect(toastAction.value?.label).toBe('Undo');
    expect(api.foods).toHaveLength(0);

    // Undo deletes exactly that entry.
    await act(async () => toastAction.value!.run());
    await settle();
    expect(api.log).toHaveLength(0);
    expect(entriesIn('Dinner')).toHaveLength(0);
    expect(toastText.value).toBe('Removed Thanksgiving dinner from dinner');
  });

  it('with items in the tray goes back to the Add sheet, tray unchanged, with the status line', async () => {
    const api = fakeApi();
    api.foods.push(YOGURT);
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.input(within(sheet).getByTestId('add-search'), { target: { value: 'yogurt' } });
    fireEvent.click(within(sheet).getAllByTestId('add-result')[0]);
    expect(within(sheet).getAllByTestId('tray-row')).toHaveLength(1);
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    type('est-name', 'Pie');
    type('est-kcal', '300');
    type('est-protein_g', '5');
    type('est-carbs_g', '40');
    type('est-fat_g', '12');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    expect(api.calls('logEstimate')).toHaveLength(1);
    const back = screen.getByTestId('add-sheet');
    expect(within(back).getAllByTestId('tray-row')).toHaveLength(1);
    expect(within(back).getByTestId('add-status').textContent).toBe('Logged Pie');
    expect(api.calls('logMeal')).toHaveLength(0);
    expect(entriesIn('Dinner')).toHaveLength(1);
    // The tray's one write is untouched: saving it logs the yogurt only.
    fireEvent.click(within(back).getByTestId('tray-save'));
    await settle();
    expect(api.calls('logMeal')).toHaveLength(1);
    expect(api.calls('logMeal')[0].payload.items).toHaveLength(1);
  });

  it('shows a problem under a field after it loses focus, and keeps Log it disabled', async () => {
    fakeApi();
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    expect(screen.queryByText('Give it a name.')).toBeNull();
    fireEvent.blur(screen.getByTestId('est-name'));
    expect(screen.getByText('Give it a name.')).toBeDefined();
    expect(screen.getByTestId('est-name').getAttribute('aria-invalid')).toBe('true');
    fireEvent.blur(screen.getByTestId('est-kcal'));
    expect(screen.getByText('Enter the calories.')).toBeDefined();
    type('est-kcal', '-5');
    expect(screen.getByText('Enter a number, 0 or more.')).toBeDefined();
    expect((screen.getByTestId('estimate-save') as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps the sheet and what was typed when the save fails, and a retry reuses the same id', async () => {
    const api = fakeApi();
    let n = 0;
    api.answer('logEstimate', (payload) => {
      n++;
      return n === 1
        ? { success: false, error: 'Network error', code: 'network' }
        : { success: true, data: entry({ ...payload, unit: 'estimate' }) };
    });
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    type('est-name', 'Pie');
    type('est-kcal', '300');
    type('est-protein_g', '5');
    type('est-carbs_g', '40');
    type('est-fat_g', '12');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    expect(screen.getByTestId('estimate-error').textContent).toBe(
      "Couldn't save. Your estimate is kept here. Try again.",
    );
    expect((screen.getByTestId('est-name') as HTMLInputElement).value).toBe('Pie');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    const ids = api.calls('logEstimate').map((c) => c.payload.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
  });

  it('asks before closing with something typed: Keep editing stays, Discard closes; nothing typed closes at once', async () => {
    const api = fakeApi();
    await open();
    let sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    fireEvent.keyDown(screen.getByTestId('estimate-sheet'), { key: 'Escape' });
    await settle();
    // Nothing typed: closes straight back to the Add sheet.
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
    expect(screen.getByTestId('add-sheet')).toBeDefined();

    sheet = screen.getByTestId('add-sheet');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    type('est-description', 'a long description that took effort');
    fireEvent.keyDown(screen.getByTestId('estimate-sheet'), { key: 'Escape' });
    await settle();
    const prompt = screen.getByTestId('discard-prompt');
    expect(prompt.getAttribute('role')).toBe('alertdialog');
    expect(within(prompt).getByRole('heading').textContent).toBe('Discard this estimate?');
    expect(prompt.textContent).toContain("What you typed won't be saved.");
    expect(document.activeElement).toBe(within(prompt).getByTestId('keep-editing'));
    fireEvent.click(within(prompt).getByTestId('keep-editing'));
    await settle();
    expect(screen.queryByTestId('discard-prompt')).toBeNull();
    expect((screen.getByTestId('est-description') as HTMLTextAreaElement).value).toContain('long description');
    fireEvent.keyDown(screen.getByTestId('estimate-sheet'), { key: 'Escape' });
    await settle();
    fireEvent.click(screen.getByTestId('discard-estimate'));
    await settle();
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
    expect(api.calls('logEstimate')).toHaveLength(0);
  });

  it('shows the counter within 200 characters of the limit', async () => {
    fakeApi();
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    expect(screen.queryByTestId('est-counter')).toBeNull();
    type('est-description', 'x'.repeat(1840));
    expect(screen.getByTestId('est-counter').textContent).toBe('1,840 / 2,000');
  });

  it('More nutrients opens the seven in label order and sends the ones given', async () => {
    const api = fakeApi();
    await open();
    const sheet = await addTo('Dinner');
    fireEvent.click(within(sheet).getByTestId('estimate-a-meal'));
    await settle();
    fireEvent.click(screen.getByTestId('est-more'));
    const extras = screen.getByTestId('est-extras');
    expect(screen.getByTestId('est-more').getAttribute('aria-expanded')).toBe('true');
    expect(extras.textContent).toContain("Leave any blank you don't know.");
    expect(Array.from(extras.querySelectorAll('label')).map((l) => l.textContent)).toEqual([
      'Saturated fat g',
      'Trans fat g',
      'Cholesterol mg',
      'Sodium mg',
      'Fiber g',
      'Sugars g',
      'Added sugars g',
    ]);
    type('est-name', 'Pie');
    type('est-kcal', '300');
    type('est-protein_g', '5');
    type('est-carbs_g', '40');
    type('est-fat_g', '12');
    type('est-sodium_mg', '640');
    type('est-fiber_g', '41');
    expect(screen.getByText('Fiber is more than carbs.')).toBeDefined();
    expect((screen.getByTestId('estimate-save') as HTMLButtonElement).disabled).toBe(true);
    type('est-fiber_g', '4');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    expect(api.calls('logEstimate')[0].payload).toMatchObject({ sodium_mg: 640, fiber_g: 4 });
    expect(api.calls('logEstimate')[0].payload).not.toHaveProperty('satfat_g');
  });
});

describe('an estimate already logged', () => {
  async function openEstimate(over: Partial<FoodLogEntry> = {}) {
    const api = fakeApi();
    api.log.push({ ...ESTIMATE, ...over });
    await open();
    fireEvent.click(within(entriesIn('Dinner')[0]).getByTestId('entry-open'));
    await settle();
    return api;
  }

  it('opens in edit mode filled with what was stored, titled Edit estimate', async () => {
    await openEstimate({ fiber_g: 8 });
    const est = screen.getByTestId('estimate-sheet');
    expect(within(est).getByRole('heading', { name: 'Edit estimate' })).toBeDefined();
    expect((screen.getByTestId('est-name') as HTMLInputElement).value).toBe('Thanksgiving dinner');
    expect((screen.getByTestId('est-description') as HTMLTextAreaElement).value).toBe('Turkey breast, stuffing, pie');
    expect((screen.getByTestId('est-kcal') as HTMLInputElement).value).toBe('1850');
    expect((screen.getByTestId('est-carbs_g') as HTMLInputElement).value).toBe('190');
    // It has one of the seven, so More nutrients is open.
    expect((screen.getByTestId('est-fiber_g') as HTMLInputElement).value).toBe('8');
    expect(within(est).getByTestId('estimate-save').textContent).toBe('Save');
    expect(within(est).getByTestId('delete-entry')).toBeDefined();
    expect(screen.queryByTestId('amount-sheet')).toBeNull();
  });

  it('saves a change, reflected in the totals, with the toast Saved', async () => {
    const api = await openEstimate();
    type('est-carbs_g', '175');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    expect(api.calls('updateLogEntry')[0].payload).toEqual({ id: 'lg_est', changes: { carbs_g: 175 } });
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
    expect(toastText.value).toBe('Saved Thanksgiving dinner');
    expect(api.log[0].carbs_g).toBe(175);
  });

  it('saving with no change closes with no write and no toast', async () => {
    const api = await openEstimate();
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    expect(api.calls('updateLogEntry')).toHaveLength(0);
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
    expect(toastText.value).toBeNull();
  });

  it('closing after a change asks first, with the editing wording', async () => {
    await openEstimate();
    type('est-name', 'Dinner at Moms');
    fireEvent.click(within(screen.getByTestId('estimate-sheet')).getByRole('button', { name: 'Close' }));
    await settle();
    expect(within(screen.getByTestId('discard-prompt')).getByRole('heading').textContent).toBe('Discard your changes?');
  });

  it('deletes through the confirmation, naming the estimate', async () => {
    const api = await openEstimate();
    fireEvent.click(screen.getByTestId('delete-entry'));
    await settle();
    const confirm = screen.getByTestId('confirm');
    expect(within(confirm).getByRole('heading').textContent).toBe('Delete Thanksgiving dinner from Dinner?');
    expect(confirm.textContent).toContain("Its calories come off today's total.");
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(api.log).toHaveLength(0);
    expect(entriesIn('Dinner')).toHaveLength(0);
    expect(toastText.value).toBe('Deleted Thanksgiving dinner');
  });

  it('an entry deleted elsewhere says so, and the button becomes Close', async () => {
    const api = await openEstimate();
    api.answer('updateLogEntry', () => ({ success: false, error: 'Log entry "lg_est" not found', code: 'x' }));
    type('est-kcal', '1700');
    fireEvent.click(screen.getByTestId('estimate-save'));
    await settle();
    expect(screen.getByTestId('estimate-error').textContent).toBe('This entry was deleted.');
    const button = screen.getByTestId('estimate-save');
    expect(button.textContent).toBe('Close');
    fireEvent.click(button);
    await settle();
    expect(screen.queryByTestId('estimate-sheet')).toBeNull();
  });
});

describe('where an estimate is kept out, and where it goes along', () => {
  it("never appears in the Add sheet's Recent, and Recent still shows the foods", async () => {
    const api = fakeApi();
    api.foods.push(YOGURT);
    api.log.push(
      ESTIMATE,
      entry({
        id: 'lg_y',
        slot: 'Breakfast',
        food_id: 'fd_yog',
        unit: 'cup',
        qty: 1,
        grams: 245,
        kcal: 150,
        logged_at: '2026-11-01T10:00:00Z',
      }),
    );
    await open();
    const sheet = await addTo('Snacks');
    const names = within(sheet)
      .queryAllByTestId('add-result')
      .map((r) => r.textContent);
    expect(names.join('|')).toContain('Greek yogurt');
    expect(names.join('|')).not.toContain('Thanksgiving');
    fireEvent.input(within(sheet).getByTestId('add-search'), { target: { value: 'thanksgiving' } });
    expect(within(sheet).getByTestId('add-no-match')).toBeDefined();
  });

  it('cannot be ticked in select mode, and says why', async () => {
    const api = fakeApi();
    api.foods.push(YOGURT);
    api.log.push(
      ESTIMATE,
      entry({ id: 'lg_y', slot: 'Dinner', food_id: 'fd_yog', unit: 'cup', qty: 1, grams: 245, kcal: 150 }),
    );
    await open();
    fireEvent.click(within(card('Dinner')).getByTestId('meal-menu'));
    fireEvent.click(screen.getByTestId('menu-select'));
    const rows = within(card('Dinner')).getAllByTestId('select-row');
    const est = rows.find((r) => r.textContent!.includes('Thanksgiving'))!;
    expect(est.getAttribute('aria-disabled')).toBe('true');
    expect(est.textContent).toContain("An estimate can't go in a usual or a recipe");
    fireEvent.click(est);
    expect(est.getAttribute('aria-pressed')).toBeNull();
    const yogurt = rows.find((r) => r.textContent!.includes('Greek yogurt'))!;
    fireEvent.click(yogurt);
    expect(within(card('Dinner')).getByTestId('save-as-recipe').textContent).toBe('Save 1 as a recipe');
  });

  it('copying the meal copies the estimate to the target meal', async () => {
    const api = fakeApi();
    api.log.push(ESTIMATE);
    await open();
    fireEvent.click(within(card('Dinner')).getByTestId('meal-menu'));
    fireEvent.click(screen.getByTestId('menu-copy-to'));
    await settle();
    const sheet = screen.getByTestId('copy-sheet');
    expect(sheet.textContent).toContain('Thanksgiving dinner');
    fireEvent.click(
      within(sheet)
        .getAllByTestId('copy-meal-chip')
        .find((c) => c.textContent === 'Lunch')!,
    );
    fireEvent.click(within(sheet).getByTestId('copy-go'));
    await settle();
    expect(api.calls('copyMeal')).toHaveLength(1);
    expect(api.log).toHaveLength(2);
    expect(entriesIn('Lunch')[0].textContent).toContain('Thanksgiving dinner');
    expect(within(entriesIn('Lunch')[0]).getByTestId('estimate-tag')).toBeDefined();
  });
});

describe('the stylesheet', () => {
  it('keeps the new controls at 44px and the four macros two by two', () => {
    const css = readGlobalCss();
    expect(rule(css, '.est-more')).toContain('min-height: var(--touch-target)');
    expect(rule(css, '.est-grid')).toContain('repeat(2, minmax(0, 1fr))');
    expect(rule(css, '.delete-entry')).toBeDefined();
    expect(rule(css, '.chip')).toContain('min-height: var(--touch-target)');
  });
});

describe('the demo API', () => {
  it('logs, edits, copies and deletes an estimate in memory', async () => {
    const { createDemoApi } = await import('../demo/demo-api');
    const api = createDemoApi();
    const made = await api.logEstimate({
      date: TODAY,
      slot: 'Dinner',
      name: 'Dinner out',
      description: 'pasta',
      kcal: 900,
      protein_g: 30,
      carbs_g: 100,
      fat_g: 40,
    });
    expect(made).toMatchObject({ unit: 'estimate', food_id: '', recipe_id: '', name: 'Dinner out', kcal: 900 });
    await expect(
      api.logEstimate({ date: TODAY, slot: 'Dinner', name: ' ', kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1 }),
    ).rejects.toThrow('name is required');
    const edited = await api.updateLogEntry(made.id, { carbs_g: 80, name: 'Dinner at Moms' });
    expect(edited).toMatchObject({ name: 'Dinner at Moms', carbs_g: 80, kcal: 900 });
    const copies = await api.copyMeal({ from_date: TODAY, from_slot: 'Dinner', to_date: TODAY, to_slot: 'Lunch' });
    const copy = copies.find((e) => e.name)!;
    expect(copy).toMatchObject({ name: 'Dinner at Moms', slot: 'Lunch', carbs_g: 80, description: 'pasta' });
    const totals = await api.getFoodLogTotals(TODAY, TODAY);
    expect(totals.days[0].kcal).toBeGreaterThanOrEqual(1800);
    await api.deleteLogEntry(made.id);
    expect((await api.getFoodLog(TODAY, TODAY)).some((e) => e.id === made.id)).toBe(false);
    await waitFor(() => {});
  });
});
