// Estimates in the demo (#953): the API's `logEstimate` and an estimate's `updateLogEntry`, mirrored for the demo
// layer, which has no Sheet. The rules are apps-script/src/log.js's (`estimateSnapshot`): a name, the four macros,
// the seven optional, each a number of at least 0, stored to 0.1 with no amount and nothing partial.
import { ApiError } from '../api/client';
import { EXTRA_KEYS, type EstimateInput, type FoodLogEntry, type LogEntryChange } from '../api/types';

const round1 = (n: number) => Math.round(n * 10) / 10;
const FIELDS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', ...EXTRA_KEYS] as const;

type Fields = Partial<Pick<FoodLogEntry, 'name' | 'description' | (typeof FIELDS)[number]>>;

/**
 * An estimate entry as the API would store it: `fields` are what was sent, over `existing` when editing. Throws the
 * API's refusal for a blank or long name, a long description, a missing or negative number.
 */
export function estimateEntry(
  id: string,
  base: { date: string; slot: FoodLogEntry['slot'] },
  fields: Fields,
  existing: FoodLogEntry | undefined,
  nowIso: string,
): FoodLogEntry {
  const name = (fields.name ?? '').trim();
  if (!name) throw new ApiError('name is required');
  if (name.length > 120) throw new ApiError('name must be at most 120 characters');
  const description = (fields.description ?? '').trim();
  if (description.length > 2000) throw new ApiError('description must be at most 2000 characters');
  const numbers: Record<string, number | null> = {};
  for (const [i, f] of FIELDS.entries()) {
    const v = fields[f];
    if (v === undefined || v === null) {
      if (i < 4) throw new ApiError(`${f} is required`);
      numbers[f] = null;
    } else {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new ApiError(`${f} must be a number`);
      if (v < 0) throw new ApiError(`${f} must be at least 0`);
      numbers[f] = round1(v);
    }
  }
  const n = (f: string) => numbers[f];
  if (n('fiber_g') !== null && n('fiber_g')! > n('carbs_g')!) throw new ApiError('fiber is more than carbs');
  if (n('sugars_g') !== null && n('sugars_g')! > n('carbs_g')!) throw new ApiError('sugars are more than carbs');
  if ((n('satfat_g') ?? 0) + (n('transfat_g') ?? 0) > n('fat_g')! + 1e-9) {
    throw new ApiError('saturated and trans fat add up to more than fat');
  }
  return {
    id,
    date: base.date,
    slot: base.slot,
    food_id: '',
    recipe_id: '',
    qty: 1,
    unit: 'estimate',
    grams: null,
    ...(numbers as Pick<FoodLogEntry, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'>),
    partial: false,
    source: existing?.source ?? 'app',
    logged_at: existing?.logged_at ?? nowIso,
    created: existing?.created ?? nowIso,
    updated: nowIso,
    group_id: '',
    group_name: '',
    usual_id: '',
    usual_line_id: '',
    name,
    description,
  } as FoodLogEntry;
}

/** The entry an `updateLogEntry` on an estimate makes: what is sent over what is stored; an amount or a food is refused. */
export function editedEstimate(was: FoodLogEntry, changes: LogEntryChange, nowIso: string): FoodLogEntry {
  const c = changes as Record<string, unknown>;
  if (c.food_id || c.recipe_id) throw new ApiError('an estimate cannot be given a food_id or recipe_id');
  if (c.qty !== undefined || c.unit !== undefined) throw new ApiError('an estimate has no amount to change');
  const merged: Fields = { name: was.name, description: was.description };
  for (const f of FIELDS) merged[f] = (was[f] ?? null) as never;
  for (const f of ['name', 'description', ...FIELDS] as const) if (f in c) merged[f] = c[f] as never;
  return estimateEntry(was.id, { date: was.date, slot: changes.slot ?? was.slot }, merged, was, nowIso);
}

/** A copy of an estimate on another meal, with the same name, description and numbers. */
export function copiedEstimate(e: FoodLogEntry, id: string, date: string, slot: FoodLogEntry['slot'], nowIso: string) {
  return { ...e, id, date, slot, logged_at: nowIso, created: nowIso, updated: nowIso, source: 'app' as const };
}

export type { EstimateInput };
