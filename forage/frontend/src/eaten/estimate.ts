// An estimate (#953): a meal logged by its totals. The sheet's rules, in one place and with no view: what a field
// may hold, the messages under it, the check line, and what an edit changes. Wording is fixed by
// forage/docs/design/953-meal-estimate.md; the API applies the same rules and its refusal is shown when it gets that far.
import { ApiError } from '../api/client';
import { EXTRA_KEYS, type EstimateInput, type ExtraKey, type FoodLogEntry, type LogEntryChange } from '../api/types';
import { numberOf } from '../library/food-math';

export const MAX_NAME = 120;
export const MAX_DESCRIPTION = 2000;
/** The counter under the description shows within this many characters of the limit. */
export const COUNTER_FROM = 200;
const MAX_MACRO = 99999;
const MAX_MG = 100000;

export const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;
export type MacroKey = (typeof MACROS)[number];

export const MACRO_LABELS: Record<MacroKey, string> = {
  kcal: 'Calories',
  protein_g: 'Protein',
  carbs_g: 'Carbs',
  fat_g: 'Fat',
};
export const MACRO_UNITS: Record<MacroKey, string> = { kcal: 'kcal', protein_g: 'g', carbs_g: 'g', fat_g: 'g' };
const MACRO_NOUN: Record<MacroKey, string> = { kcal: 'calories', protein_g: 'protein', carbs_g: 'carbs', fat_g: 'fat' };

/** The seven in label order, as #776 lays them out (flat, one column), with their unit. */
export const EXTRA_FIELDS: { key: ExtraKey; label: string; unit: string }[] = [
  { key: 'satfat_g', label: 'Saturated fat', unit: 'g' },
  { key: 'transfat_g', label: 'Trans fat', unit: 'g' },
  { key: 'cholesterol_mg', label: 'Cholesterol', unit: 'mg' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg' },
  { key: 'fiber_g', label: 'Fiber', unit: 'g' },
  { key: 'sugars_g', label: 'Sugars', unit: 'g' },
  { key: 'added_sugars_g', label: 'Added sugars', unit: 'g' },
];

/** What the sheet's fields hold, as typed. */
export interface Draft {
  name: string;
  description: string;
  macros: Record<MacroKey, string>;
  extras: Record<ExtraKey, string>;
}

const text = (n: number | null | undefined) => (typeof n === 'number' ? String(n) : '');

export function emptyDraft(): Draft {
  return {
    name: '',
    description: '',
    macros: { kcal: '', protein_g: '', carbs_g: '', fat_g: '' },
    extras: Object.fromEntries(EXTRA_KEYS.map((k) => [k, ''])) as Record<ExtraKey, string>,
  };
}

/** The fields as the stored entry holds them. */
export function draftOf(e: FoodLogEntry): Draft {
  return {
    name: e.name ?? '',
    description: e.description ?? '',
    macros: { kcal: text(e.kcal), protein_g: text(e.protein_g), carbs_g: text(e.carbs_g), fat_g: text(e.fat_g) },
    extras: Object.fromEntries(EXTRA_KEYS.map((k) => [k, text(e[k])])) as Record<ExtraKey, string>,
  };
}

/** Whether any of the seven holds something, so an edit opens More nutrients. */
export const hasExtras = (d: Draft) => EXTRA_KEYS.some((k) => d.extras[k].trim() !== '');

/** A typed number, or null when blank or not a number. */
const num = (t: string) => numberOf(t);

/** The problem under each field (the first one that applies), or none. */
export interface Problems {
  name?: string;
  macros: Partial<Record<MacroKey, string>>;
  extras: Partial<Record<ExtraKey, string>>;
}

export function problems(d: Draft): Problems {
  const out: Problems = { macros: {}, extras: {} };
  if (!d.name.trim()) out.name = 'Give it a name.';
  for (const k of MACROS) {
    const t = d.macros[k].trim();
    if (t === '') out.macros[k] = `Enter the ${MACRO_NOUN[k]}.`;
    else {
      const n = num(t);
      if (n === null || n < 0) out.macros[k] = 'Enter a number, 0 or more.';
      else if (n > MAX_MACRO) out.macros[k] = "That's more than 99,999.";
    }
  }
  const good = (k: MacroKey) => (out.macros[k] ? null : num(d.macros[k]));
  for (const { key } of EXTRA_FIELDS) {
    const t = d.extras[key].trim();
    if (t === '') continue;
    const n = num(t);
    if (n === null || n < 0) out.extras[key] = 'Enter a number, 0 or more.';
  }
  // A number the cross-checks may use: one that parsed, whatever a cross-check later says about it.
  const unreadable = new Set(Object.keys(out.extras));
  const v = (k: ExtraKey) => (unreadable.has(k) || d.extras[k].trim() === '' ? null : num(d.extras[k]));
  const fail = (k: ExtraKey, message: string) => {
    if (!out.extras[k]) out.extras[k] = message;
  };
  const carbs = good('carbs_g');
  const fat = good('fat_g');
  // The seven's cross-checks are #756's, against the carbs and fat above, each only when both sides are known.
  if (fat !== null && (v('satfat_g') !== null || v('transfat_g') !== null)) {
    if ((v('satfat_g') ?? 0) + (v('transfat_g') ?? 0) > fat + 1e-9) {
      fail('satfat_g', 'Saturated and trans fat add up to more than fat.');
    }
  }
  if (carbs !== null) {
    if (v('fiber_g') !== null && v('fiber_g')! > carbs) fail('fiber_g', 'Fiber is more than carbs.');
    if (v('sugars_g') !== null && v('sugars_g')! > carbs) fail('sugars_g', 'Sugars are more than carbs.');
  }
  if (v('added_sugars_g') !== null) {
    const sugars = v('sugars_g');
    if (sugars !== null ? v('added_sugars_g')! > sugars : carbs !== null && v('added_sugars_g')! > carbs) {
      fail(
        'added_sugars_g',
        sugars !== null ? 'Added sugars are more than sugars.' : 'Added sugars are more than carbs.',
      );
    }
  }
  for (const k of ['cholesterol_mg', 'sodium_mg'] as const) {
    if (v(k) !== null && v(k)! > MAX_MG) fail(k, "That's more than 100,000 mg.");
  }
  return out;
}

export const isValid = (p: Problems) => !p.name && !Object.keys(p.macros).length && !Object.keys(p.extras).length;

/**
 * The check line: `The macros add up to about 1,842 kcal.`, from 4 x protein + 4 x carbs + 9 x fat, plus ` Worth a
 * second look.` when that is more than 15% of the calories away. Null until all four hold a number. Never blocks.
 */
export function checkLine(d: Draft): string | null {
  const [kcal, protein, carbs, fat] = MACROS.map((k) => num(d.macros[k]));
  if ([kcal, protein, carbs, fat].some((n) => n === null || n < 0)) return null;
  const sum = Math.round(4 * protein! + 4 * carbs! + 9 * fat!);
  const off = Math.abs(sum - kcal!) > 0.15 * kcal!;
  return `The macros add up to about ${sum.toLocaleString('en-US')} kcal.${off ? ' Worth a second look.' : ''}`;
}

/** The trimmed name and description and the numbers, for `logEstimate`; call only when `isValid`. */
export function inputOf(d: Draft, id: string, date: string, slot: EstimateInput['slot']): EstimateInput {
  const out: EstimateInput = {
    id,
    date,
    slot,
    name: d.name.trim(),
    kcal: num(d.macros.kcal)!,
    protein_g: num(d.macros.protein_g)!,
    carbs_g: num(d.macros.carbs_g)!,
    fat_g: num(d.macros.fat_g)!,
  };
  if (d.description.trim()) out.description = d.description.trim();
  for (const k of EXTRA_KEYS) {
    const n = num(d.extras[k]);
    if (n !== null) out[k] = n;
  }
  return out;
}

/** An edit's changes against the stored entry: only what differs. Empty when nothing changed. */
export function changesOf(d: Draft, was: FoodLogEntry, slot: FoodLogEntry['slot']): LogEntryChange {
  const out: LogEntryChange = {};
  if (slot !== was.slot) out.slot = slot;
  if (d.name.trim() !== (was.name ?? '')) out.name = d.name.trim();
  if (d.description.trim() !== (was.description ?? '')) out.description = d.description.trim();
  for (const k of MACROS) {
    const n = num(d.macros[k])!;
    if (n !== was[k]) out[k] = n;
  }
  for (const k of EXTRA_KEYS) {
    const n = num(d.extras[k]);
    const had = typeof was[k] === 'number' ? (was[k] as number) : null;
    if (n !== had) out[k] = n;
  }
  return out;
}

/** Whether anything is typed (new) or changed (an edit): what closing would lose. */
export function isDirty(d: Draft, start: Draft): boolean {
  const same = (a: string, b: string) => a.trim() === b.trim();
  return !(
    same(d.name, start.name) &&
    same(d.description, start.description) &&
    MACROS.every((k) => same(d.macros[k], start.macros[k])) &&
    EXTRA_KEYS.every((k) => same(d.extras[k], start.extras[k]))
  );
}

/** A refused write, in fixed words: the entry deleted meanwhile (the button then closes the sheet), else the API's text. */
export function estimateRefusal(err: unknown): { text: string; gone: boolean } {
  if (err instanceof ApiError && err.code !== 'network' && err.code !== 'unconfigured') {
    if (/Log entry ".*" not found/.test(err.message)) return { text: 'This entry was deleted.', gone: true };
    return { text: `Couldn't save: ${err.message}.`, gone: false };
  }
  return { text: "Couldn't save. Your estimate is kept here. Try again.", gone: false };
}
