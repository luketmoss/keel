// #953: an estimate is a third kind of food log entry: a name, a description and numbers
// typed in, with no food or recipe behind them. Written by logEstimate, edited by
// updateLogEntry, counted in every total, and refused by the actions that hold foods.

import { describe, expect, it } from 'vitest';
import { loadApi, type Api } from './apps-script-sandbox';

const DAY = '2026-11-26';
const SEVEN = ['satfat_g', 'transfat_g', 'cholesterol_mg', 'sodium_mg', 'fiber_g', 'sugars_g', 'added_sugars_g'];

const EST = {
  date: DAY,
  slot: 'Dinner',
  name: 'Thanksgiving dinner',
  description: 'Turkey breast, stuffing, pie',
  kcal: 1850,
  protein_g: 95,
  carbs_g: 190,
  fat_g: 78,
};

function seed(api: Api) {
  api.ok('upsertFood', {
    payload: { id: 'oats', name: 'Oats', kcal_100g: 380, protein_100g: 13, carbs_100g: 68, fat_100g: 7, servings_json: [{ name: 'cup', g: 80 }] },
  });
  api.ok('upsertFood', { payload: { id: 'egg', name: 'Egg', kcal_100g: 143, protein_100g: 13, carbs_100g: 1, fat_100g: 10, servings_json: [{ name: 'egg', g: 50 }] } });
  api.ok('upsertRecipe', { payload: { id: 'stew', name: 'Stew', servings: 2, lines: [{ text: '200 g oats', qty: 200, unit: 'g', food_id: 'oats' }] } });
}

const estimate = (api: Api, extra: Record<string, unknown> = {}) => api.ok('logEstimate', { payload: { ...EST, ...extra } });

describe('logEstimate', () => {
  it('writes one row with the numbers sent and no food, recipe or grams (AC 1)', () => {
    const api = loadApi();
    const e = estimate(api);
    expect(e).toMatchObject({
      date: DAY, slot: 'Dinner', food_id: '', recipe_id: '', grams: null, qty: 1, unit: 'estimate', partial: false,
      name: 'Thanksgiving dinner', description: 'Turkey breast, stuffing, pie',
      kcal: 1850, protein_g: 95, carbs_g: 190, fat_g: 78, source: 'mcp',
    });
    for (const k of SEVEN) expect(e[k]).toBeNull();
    expect(e.id).toMatch(/^lg_[0-9a-f]{8}$/);
    expect(api.rows('FoodLog')).toHaveLength(1);
    expect(api.ok('getFoodLog')[0]).toMatchObject({ name: 'Thanksgiving dinner', description: 'Turkey breast, stuffing, pie', unit: 'estimate' });
  });

  it('trims the name and description, rounds to 0.1 and keeps the seven it was given', () => {
    const api = loadApi();
    const e = estimate(api, { name: '  Pie  ', description: '  slice  ', kcal: 300.26, fiber_g: 4.04, sodium_mg: 500 });
    expect(e).toMatchObject({ name: 'Pie', description: 'slice', kcal: 300.3, fiber_g: 4, sodium_mg: 500, satfat_g: null });
  });

  it('with dry_run answers the same row and writes nothing', () => {
    const api = loadApi();
    const dry = estimate(api, { id: 'lg_dry', dry_run: true });
    expect(dry).toMatchObject({ id: 'lg_dry', name: 'Thanksgiving dinner', unit: 'estimate', kcal: 1850 });
    expect(api.rows('FoodLog')).toEqual([]);
    expect(api.rows('MCPChangeLog')).toEqual([]);
  });

  it('allows 0 for a number, and a blank description', () => {
    const api = loadApi();
    const e = api.ok('logEstimate', { payload: { date: DAY, slot: 'Snacks', name: 'Black coffee', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 } });
    expect(e).toMatchObject({ kcal: 0, description: '' });
  });

  it('sent twice with the same id leaves one row (AC 3)', () => {
    const api = loadApi();
    const a = estimate(api, { id: 'lg_retry' });
    const b = estimate(api, { id: 'lg_retry' });
    expect(b.id).toBe(a.id);
    expect(b.logged_at).toBe(a.logged_at);
    expect(api.rows('FoodLog')).toHaveLength(1);
  });

  const refused: [string, Record<string, unknown>, RegExp][] = [
    ['a missing name', { name: undefined }, /name is required/],
    ['a blank name', { name: '   ' }, /name is required/],
    ['a name over 120 characters', { name: 'x'.repeat(121) }, /name must be at most 120/],
    ['a description over 2,000 characters', { description: 'x'.repeat(2001) }, /description must be at most 2000/],
    ['a missing kcal', { kcal: undefined }, /kcal is required/],
    ['a missing protein', { protein_g: '' }, /protein_g is required/],
    ['a missing carbs', { carbs_g: null }, /carbs_g is required/],
    ['a missing fat', { fat_g: undefined }, /fat_g is required/],
    ['a negative kcal', { kcal: -1 }, /kcal must be at least 0/],
    ['a negative fat', { fat_g: -0.1 }, /fat_g must be at least 0/],
    ['a negative extra nutrient', { fiber_g: -1 }, /fiber_g must be at least 0/],
    ['fiber over carbs', { fiber_g: 191 }, /fiber is more than carbs \(fiber_g > carbs_g\)/],
    ['sugars over carbs', { sugars_g: 191 }, /sugars are more than carbs/],
    ['added sugars over sugars', { sugars_g: 10, added_sugars_g: 11 }, /added sugars are more than sugars/],
    ['saturated and trans over fat', { satfat_g: 50, transfat_g: 30 }, /saturated and trans fat add up to more than fat/],
    ['sodium over 100,000 mg', { sodium_mg: 100001 }, /sodium_mg must be at most 100000/],
    ['a food_id', { food_id: 'oats' }, /no food_id or recipe_id/],
    ['a date that is not one', { date: 'nov 26' }, /date must be a date/],
    ['a slot that is not one', { slot: 'Brunch' }, /slot must be one of/],
  ];
  it.each(refused)('is refused for %s, naming it, and writes nothing (AC 2)', (_label, extra, message) => {
    const api = loadApi();
    seed(api);
    const logged = api.rows('MCPChangeLog').length;
    const res = api.call('logEstimate', { payload: { ...EST, ...extra } });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(message);
    expect(api.rows('FoodLog')).toEqual([]);
    expect(api.rows('MCPChangeLog')).toHaveLength(logged);
  });

  it('refuses an id that is a food entry', () => {
    const api = loadApi();
    seed(api);
    api.ok('logFood', { payload: { id: 'lg_food', date: DAY, slot: 'Lunch', food_id: 'oats', qty: 1, unit: 'cup' } });
    const res = api.call('logEstimate', { payload: { ...EST, id: 'lg_food' } });
    expect(res.error).toMatch(/not an estimate/);
    expect(api.ok('getFoodLog')[0].food_id).toBe('oats');
  });
});

describe('food and recipe entries keep name and description blank (AC 4)', () => {
  it('logFood, logMeal, logUsual and copyMeal write them blank', () => {
    const api = loadApi();
    seed(api);
    const food = api.ok('logFood', { payload: { date: DAY, slot: 'Breakfast', food_id: 'oats', qty: 1, unit: 'cup' } });
    expect(food).toMatchObject({ name: '', description: '' });
    const recipe = api.ok('logFood', { payload: { date: DAY, slot: 'Lunch', recipe_id: 'stew', qty: 1 } });
    expect(recipe).toMatchObject({ name: '', description: '' });
    api.ok('logMeal', { payload: { date: DAY, slot: 'Snacks', items: [{ food_id: 'egg', qty: 2, unit: 'egg' }] } });
    const usual = api.ok('upsertUsual', { payload: { name: 'Eggs', slot: 'Snacks', lines: [{ food_id: 'egg', qty: 1, unit: 'egg' }] } });
    api.ok('logUsual', { payload: { usual_id: usual.id, date: DAY, slot: 'Dinner' } });
    const copied = api.ok('copyMeal', { payload: { from_date: DAY, from_slot: 'Breakfast', to_date: DAY, to_slot: 'Dinner' } });
    expect(copied[0]).toMatchObject({ name: '', description: '', food_id: 'oats' });
    for (const row of api.ok('getFoodLog')) expect(row).toMatchObject({ name: '', description: '' });
  });

  it('logFood refuses a name alongside a food', () => {
    const api = loadApi();
    seed(api);
    const res = api.call('logFood', { payload: { date: DAY, slot: 'Lunch', food_id: 'oats', qty: 1, unit: 'cup', name: 'x' } });
    expect(res.error).toMatch(/exactly one of food_id, recipe_id and name/);
  });
});

describe('updateLogEntry', () => {
  it('changes an estimate\'s name, description, numbers, date and slot as sent, and leaves the rest (AC 5)', () => {
    const api = loadApi();
    const e = estimate(api, { fiber_g: 8 });
    const u = api.ok('updateLogEntry', {
      payload: { id: e.id, changes: { name: 'Dinner at Mom\'s', description: '', carbs_g: 175, date: '2026-11-27', slot: 'Lunch', sodium_mg: 900 } },
    });
    expect(u).toMatchObject({
      id: e.id, name: 'Dinner at Mom\'s', description: '', carbs_g: 175, date: '2026-11-27', slot: 'Lunch',
      kcal: 1850, protein_g: 95, fat_g: 78, fiber_g: 8, sodium_mg: 900, unit: 'estimate', qty: 1, grams: null, partial: false,
      logged_at: e.logged_at, created: e.created,
    });
    expect(api.rows('FoodLog')).toHaveLength(1);
  });

  it('can blank an extra nutrient by sending null, and refuses a cross-check broken by the merge', () => {
    const api = loadApi();
    const e = estimate(api, { fiber_g: 8 });
    expect(api.ok('updateLogEntry', { payload: { id: e.id, changes: { fiber_g: null } } }).fiber_g).toBeNull();
    const res = api.call('updateLogEntry', { payload: { id: e.id, changes: { carbs_g: 5, sugars_g: 6 } } });
    expect(res.error).toMatch(/sugars are more than carbs/);
    expect(api.ok('getFoodLog')[0].carbs_g).toBe(190);
  });

  it('refuses a blank name, and a dry run writes nothing', () => {
    const api = loadApi();
    const e = estimate(api);
    expect(api.call('updateLogEntry', { payload: { id: e.id, changes: { name: ' ' } } }).error).toMatch(/name is required/);
    const dry = api.ok('updateLogEntry', { payload: { id: e.id, changes: { kcal: 100 }, dry_run: true } });
    expect(dry.kcal).toBe(100);
    expect(api.ok('getFoodLog')[0].kcal).toBe(1850);
  });

  it('refuses a food_id or recipe_id for an estimate, and an amount', () => {
    const api = loadApi();
    seed(api);
    const e = estimate(api);
    expect(api.call('updateLogEntry', { payload: { id: e.id, changes: { food_id: 'oats', qty: 1, unit: 'cup' } } }).error).toMatch(/cannot be given a food_id/);
    expect(api.call('updateLogEntry', { payload: { id: e.id, changes: { recipe_id: 'stew' } } }).error).toMatch(/cannot be given a recipe_id/);
    expect(api.call('updateLogEntry', { payload: { id: e.id, changes: { qty: 2 } } }).error).toMatch(/no qty/);
    expect(api.ok('getFoodLog')[0]).toMatchObject({ name: 'Thanksgiving dinner', food_id: '' });
  });

  it('refuses name, description and the numbers for a food or a recipe entry', () => {
    const api = loadApi();
    seed(api);
    const food = api.ok('logFood', { payload: { date: DAY, slot: 'Lunch', food_id: 'oats', qty: 1, unit: 'cup' } });
    const recipe = api.ok('logFood', { payload: { date: DAY, slot: 'Lunch', recipe_id: 'stew', qty: 1 } });
    for (const id of [food.id, recipe.id]) {
      for (const changes of [{ name: 'x' }, { description: 'x' }, { kcal: 100 }, { protein_g: 1 }, { carbs_g: 1 }, { fat_g: 1 }, { fiber_g: 1 }, { sodium_mg: 1 }]) {
        const res = api.call('updateLogEntry', { payload: { id, changes } });
        expect(res.success, JSON.stringify(changes)).toBe(false);
        expect(res.error).toMatch(/can be changed only on an estimate/);
      }
    }
    // Date and slot still work on a food entry.
    expect(api.ok('updateLogEntry', { payload: { id: food.id, changes: { slot: 'Dinner' } } }).slot).toBe('Dinner');
  });

  it('refuses turning a food entry into an estimate by clearing its food', () => {
    const api = loadApi();
    seed(api);
    const food = api.ok('logFood', { payload: { date: DAY, slot: 'Lunch', food_id: 'oats', qty: 1, unit: 'cup' } });
    expect(api.call('updateLogEntry', { payload: { id: food.id, changes: { food_id: '', name: 'x' } } }).success).toBe(false);
    expect(api.ok('getFoodLog')[0].food_id).toBe('oats');
  });
});

describe('totals, copy, groups and combos', () => {
  it('getFoodLogTotals counts an estimate in its day and meal, extras included (AC 6)', () => {
    const api = loadApi();
    seed(api);
    estimate(api, { fiber_g: 9, sodium_mg: 1200 });
    api.ok('logFood', { payload: { date: DAY, slot: 'Dinner', food_id: 'egg', qty: 2, unit: 'egg' } });
    const totals = api.ok('getFoodLogTotals', { from: DAY, to: DAY, by_meal: true });
    const day = totals.days[0];
    expect(day).toMatchObject({ date: DAY, entries: 2, unknown_entries: 0, kcal: 1850 + 143, protein_g: 95 + 13, partial: false });
    expect(day.fiber_g).toBe(9);
    expect(day.sodium_mg).toBe(1200);
    expect(day.meals).toHaveLength(1);
    expect(day.meals[0]).toMatchObject({ slot: 'Dinner', entries: 2, kcal: 1993, fiber_g: 9 });
  });

  it('a day whose only entry is an estimate is present and not partial', () => {
    const api = loadApi();
    estimate(api);
    const totals = api.ok('getFoodLogTotals', { from: DAY, to: DAY });
    expect(totals.days).toHaveLength(1);
    expect(totals.days[0]).toMatchObject({ entries: 1, kcal: 1850, fat_g: 78, partial: false, unknown_entries: 0 });
    expect(totals.days[0].fiber_g).toBeNull();
  });

  it('copyMeal copies an estimate with the same name, description and numbers (AC 7)', () => {
    const api = loadApi();
    estimate(api, { fiber_g: 7 });
    const copies = api.ok('copyMeal', { payload: { from_date: DAY, from_slot: 'Dinner', to_date: DAY, to_slot: 'Lunch' } });
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({
      slot: 'Lunch', name: 'Thanksgiving dinner', description: 'Turkey breast, stuffing, pie', food_id: '', recipe_id: '',
      unit: 'estimate', qty: 1, kcal: 1850, protein_g: 95, carbs_g: 190, fat_g: 78, fiber_g: 7, grams: null,
    });
    expect(copies[0].id).not.toBe(api.ok('getFoodLog').find((r: { slot: string }) => r.slot === 'Dinner').id);
    expect(api.rows('FoodLog')).toHaveLength(2);
  });

  it('logGroup, logMeal and setLogGroup refuse an estimate, naming it, and write nothing (AC 8)', () => {
    const api = loadApi();
    seed(api);
    const e = estimate(api);
    const before = JSON.stringify(api.rows('FoodLog'));

    const group = api.call('logGroup', { payload: { date: DAY, slot: 'Dinner', name: 'Mix', items: [{ food_id: 'oats', qty: 1, unit: 'cup' }, { name: 'Pie', kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1 }] } });
    expect(group.error).toMatch(/items\[2\] is an estimate/);

    const meal = api.call('logMeal', { payload: { date: DAY, slot: 'Dinner', items: [{ food_id: 'oats', qty: 1, unit: 'cup' }, { name: 'Pie', kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1 }] } });
    expect(meal.error).toMatch(/items\[2\]: is an estimate/);

    const set = api.call('setLogGroup', { payload: { ids: [e.id], group: { name: 'Mix' } } });
    expect(set.error).toMatch(/is an estimate "Thanksgiving dinner"/);

    expect(JSON.stringify(api.rows('FoodLog'))).toBe(before);
  });

  it('getCombos is the same with or without estimates in the log', () => {
    const api = loadApi();
    seed(api);
    for (const date of ['2026-10-20', '2026-10-21', '2026-10-22']) {
      api.ok('logFood', { payload: { date, slot: 'Breakfast', food_id: 'oats', qty: 1, unit: 'cup' } });
      api.ok('logFood', { payload: { date, slot: 'Breakfast', food_id: 'egg', qty: 1, unit: 'egg' } });
    }
    const without = api.ok('getCombos', { slot: 'Breakfast', days: 60 });
    for (const date of ['2026-10-20', '2026-10-21', '2026-10-22']) estimate(api, { date, slot: 'Breakfast' });
    const withEstimates = api.ok('getCombos', { slot: 'Breakfast', days: 60 });
    expect(withEstimates).toEqual(without);
  });

  it('deleteLogEntry deletes an estimate', () => {
    const api = loadApi();
    const e = estimate(api);
    expect(api.ok('deleteLogEntry', { payload: { id: e.id } })).toEqual({ id: e.id, deleted: true });
    expect(api.rows('FoodLog')).toEqual([]);
  });
});

describe('schema, undo and callers', () => {
  it('ensureSchema appends name and description to a FoodLog at the current headers and sets version 8 (AC 9)', () => {
    const api = loadApi();
    const fields = api.sandbox.TABS.FoodLog.fields as string[];
    expect(fields.slice(-2)).toEqual(['name', 'description']);
    expect(api.sandbox.SCHEMA_VERSION).toBe('8');
    const sheet = api.ss.getSheetByName('FoodLog')!;
    sheet.rows[0] = sheet.rows[0].slice(0, fields.length - 2);
    api.ok('setConfig', { payload: { key: 'schema_version', value: '7' } });
    const data = api.ok('ensureSchema');
    expect(data.extended).toEqual([{ tab: 'FoodLog', added: ['name', 'description'] }]);
    expect(data.schema_version).toBe('8');
    expect(api.ss.getSheetByName('FoodLog')!.rows[0]).toEqual(fields);
  });

  it('undoCall undoes a key caller\'s logEstimate and its updateLogEntry (AC 10)', () => {
    const api = loadApi();
    const e = api.ok('logEstimate', { payload: { ...EST, call_id: 'est-1' } });
    api.ok('updateLogEntry', { payload: { id: e.id, changes: { kcal: 1700 }, call_id: 'est-2' } });
    expect(api.ok('getChangeLog', { call_id: 'est-1' })[0]).toMatchObject({ action: 'logEstimate', tab: 'FoodLog' });

    api.ok('undoCall', { payload: { call_id: 'est-2', confirm: true } });
    expect(api.ok('getFoodLog')[0].kcal).toBe(1850);
    api.ok('undoCall', { payload: { call_id: 'est-1', confirm: true } });
    expect(api.rows('FoodLog')).toEqual([]);
  });

  it('a dry run is not logged for undo', () => {
    const api = loadApi();
    api.ok('logEstimate', { payload: { ...EST, dry_run: true, call_id: 'dry-1' } });
    expect(api.rows('MCPChangeLog')).toEqual([]);
  });

  it('the app\'s token may call logEstimate, and a Thrive token is refused it (AC 11)', () => {
    const APP = 'forage-1234.apps.googleusercontent.com';
    const THRIVE = 'thrive-5678.apps.googleusercontent.com';
    const email = 'owner@example.com';
    const props = { TOKEN_CLIENT_ID: APP, TOKEN_ALLOWED_EMAIL: email, TOKEN_THRIVE_CLIENT_ID: THRIVE };
    const reply = (aud: string) => () => ({
      status: 200,
      body: JSON.stringify({ aud, azp: aud, email, email_verified: 'true', expires_in: '3599' }),
    });
    const app = loadApi({ properties: props, tokeninfo: reply(APP) });
    const made = app.post({ action: 'logEstimate', access_token: 'tok-app', payload: EST });
    expect(made.success).toBe(true);
    expect(made.data).toMatchObject({ name: 'Thanksgiving dinner', source: 'app' });
    expect(app.sandbox.TOKEN_ACTIONS).toContain('logEstimate');
    expect(app.sandbox.THRIVE_TOKEN_ACTIONS).not.toContain('logEstimate');

    const thrive = loadApi({ properties: props, tokeninfo: reply(THRIVE) });
    const refused = thrive.post({ action: 'logEstimate', access_token: 'tok-thrive', payload: EST });
    expect(refused).toMatchObject({ success: false, code: 'not_permitted' });
    expect(thrive.rows('FoodLog')).toEqual([]);
  });
});
