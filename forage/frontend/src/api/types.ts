// The Forage API's shapes (#703, #706, #707, #708, #709, #718, #719, #712), mirrored from apps-script/src. A change
// to a response shape changes this file in the same pull request.

export type FoodKind = 'ingredient' | 'packaged';
export type FoodSource = 'usda' | 'off' | 'label' | 'manual' | '';
export type Store = 'ks' | 'costco' | 'other' | '';

export interface Weight {
  name: string;
  g: number;
}

/** #755: the seven values beyond the core four, in label order. Cholesterol and sodium are mg, the rest g. */
export const EXTRA_KEYS = [
  'satfat_g',
  'transfat_g',
  'cholesterol_mg',
  'sodium_mg',
  'fiber_g',
  'sugars_g',
  'added_sugars_g',
] as const;
export type ExtraKey = (typeof EXTRA_KEYS)[number];

/** Each one's Foods column (per 100 g). */
export const EXTRA_COLUMN: Record<ExtraKey, keyof FoodExtras> = {
  satfat_g: 'satfat_100g',
  transfat_g: 'transfat_100g',
  cholesterol_mg: 'cholesterol_mg_100g',
  sodium_mg: 'sodium_mg_100g',
  fiber_g: 'fiber_100g',
  sugars_g: 'sugars_100g',
  added_sugars_g: 'added_sugars_100g',
};

/** The seven as an entry, a serving or a day carries them: null is unknown, never 0. Absent reads as null. */
export type Extras = Partial<Record<ExtraKey, number | null>>;

/** For each of the seven, how many counted lines or entries lack it (`per_serving_unknown`, a day's `unknown`). */
export type ExtraCounts = Partial<Record<ExtraKey, number>>;

/** A Foods row's seven columns (#755), per 100 g. */
export interface FoodExtras {
  satfat_100g?: number | null;
  transfat_100g?: number | null;
  cholesterol_mg_100g?: number | null;
  sodium_mg_100g?: number | null;
  fiber_100g?: number | null;
  sugars_100g?: number | null;
  added_sugars_100g?: number | null;
}

/** A Foods row. Nutrition is per 100 g; null is unknown, never 0. Fields after `source` are #707's. */
export interface Food extends FoodExtras {
  id: string;
  name: string;
  kind: FoodKind;
  brand: string;
  category: string;
  kcal_100g: number | null;
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
  servings_json: Weight[] | null;
  source: FoodSource;
  created: string;
  updated: string;
  buy_unit?: string;
  buy_unit_plural?: string;
  buy_unit_g?: number | null;
  usual_store?: Store;
  usually_have?: boolean;
  regular?: boolean;
  packs_json?: string[] | null;
  /** #719: the pack or amount bought last time, and its date. */
  last_buy?: string;
  last_bought_on?: string;
  never_shop?: boolean;
  source_ref?: string;
  verified?: boolean;
  barcode?: string;
  /** #880: an optional label of up to 20 characters ("Crunchy PB") for tight places; blank or absent means none. */
  short_name?: string;
}

/** `getFood`: the row plus the recipes whose lines use it. */
export interface FoodDetail extends Food {
  used_by: { id: string; name: string }[];
}

/** A starter list entry (`getStarterFoods`), USDA SR Legacy per 100 g. */
export interface StarterFood {
  id: string;
  name: string;
  category: string;
  fdc: number;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  servings: Weight[];
  aliases: string[];
  /** The library food it already is, or ''. */
  in_library: string;
  /** A name-only food it would fill in, or ''. */
  can_fill: string;
}

export interface StarterResult {
  added: { starter_id: string; id: string; name: string }[];
  filled: { starter_id: string; id: string; name: string }[];
  existing: { starter_id: string; id: string; name: string }[];
}

/** `lookupBarcode`. `food` is an unsaved row (`id` blank). */
export interface BarcodeLookup {
  found: boolean;
  reason: '' | 'not_found' | 'no_nutrition';
  food: Food | null;
  warnings: 'energy_mismatch'[];
  already_in_library: { id: string; name: string } | null;
}

export interface PerServing extends Extras {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}

export type MissingReason = 'no_food' | 'no_nutrition' | 'no_weight';

/** What `computeNutrition` and the import preview answer. */
export interface Nutrition {
  per_serving: PerServing;
  /** #755: for each of the seven, the counted lines whose food lacks it. */
  per_serving_unknown?: ExtraCounts;
  missing: { line_id: string; reason: MissingReason }[];
  partial: boolean;
  lines?: { line_id: string; grams: number | null; reason: MissingReason | ''; kcal?: number | null }[];
  /** `getRecipe` only (#707): each line's grams and its kcal a serving, null when left out. */
  by_line?: { line_id: string; grams: number | null; kcal: number | null }[];
}

/** A Recipes row with what reads derive, as `getRecipes` answers it. */
export interface RecipeSummary {
  id: string;
  name: string;
  source_url: string;
  source_site: string;
  servings: number | null;
  total_min: number | null;
  notes: string;
  created: string;
  updated: string;
  nutrition: Omit<Nutrition, 'lines'>;
  partial: boolean;
  rating: number | null;
  last_cooked: string | null;
  has_walkthrough: boolean;
  /** #711: a walkthrough that passes the API's check against the lines as they are now. */
  walkthrough_ok?: boolean;
  /** #708: how many cooks, and the latest cook's id while it has no rating, else null. */
  cook_count: number;
  unrated_cook_id: string | null;
  /** #708, only on a search: the first ingredient line that matched when the name did not, else ''. */
  matched_line?: string;
}

/** #708: `getRecipes` `sort`. */
export type RecipeSort = 'newest' | 'name' | 'rating' | 'last_cooked';

/** A Cooks row (#703), as `getCooks` and `upsertCook` answer it (#708). `rating` null is not rated. */
export interface Cook {
  id: string;
  recipe_id: string;
  recipe_name: string;
  date: string;
  rating: number | null;
  note: string;
  plan_id: string;
  created: string;
}

export type Slot = 'Breakfast' | 'Lunch' | 'Dinner' | 'After dinner' | 'Snacks';
export const SLOTS: Slot[] = ['Breakfast', 'Lunch', 'Dinner', 'After dinner', 'Snacks'];

/**
 * #709: a Plan row as `getPlan` and the plan writes answer it. Exactly one of
 * `recipe_id` and `note` is set. The fields after `updated` are derived by
 * the API on read: `kcal_serving` is null when unknown, never 0, and is rounded
 * only for display.
 */
export interface PlanEntry {
  id: string;
  date: string;
  slot: Slot;
  recipe_id: string;
  note: string;
  trip_id: string;
  created: string;
  updated: string;
  recipe_name: string;
  servings: number | null;
  kcal_serving: number | null;
  partial: boolean;
  trip_status: '' | 'open' | 'closed';
  on_trip: boolean;
  shopped: boolean;
}

/** `getPlan`: the entries by date, slot and creation, and the banner's count. */
export interface PlanResult {
  entries: PlanEntry[];
  not_on_trip: number;
  /** #719: the open trip's late meals; [] with no trip open. */
  late_meals?: LateMeal[];
}

/** #719: a recipe meal planned after the open trip's list was made, inside its dates, by date then slot. */
export interface LateMeal {
  plan_id: string;
  recipe_name: string;
  date: string;
  slot: Slot;
}

// ---- #718: shopping trips. Every amount, count and breakdown here is the API's (trips.js).

/** Where an item is got: Have it, a store, or '' (not sorted). */
export type TripChoice = 'have' | 'ks' | 'costco' | 'other' | '';
export type TripStore = 'ks' | 'costco' | 'other';
export const TRIP_STORES: TripStore[] = ['ks', 'costco', 'other'];

/** One meal line behind an item, expanded from the item's snapshot. `text` is '' when the recipe line is gone. */
export interface TripLine {
  plan_id: string;
  date: string;
  slot: string;
  recipe_name: string;
  line_id: string;
  text: string;
  amt: string;
}

export interface TripItem {
  food_id: string;
  name: string;
  category: string;
  choice: TripChoice;
  suggested: boolean;
  bought: boolean;
  /** #719's. */
  buy: string;
  mine: boolean;
  /** What the meals need (`about 6 onions`), or null for an item with no lines. */
  need: string | null;
  lines: TripLine[];
  /** #719: copied from the food, for the buying amount sheet. */
  packs?: string[];
  last_buy?: string;
  last_bought_on?: string;
}

export interface TripMeal {
  plan_id: string;
  date: string;
  slot: Slot;
  recipe_id: string;
  recipe_name: string;
}

export interface TripCounts {
  all: number;
  todo: number;
  have: number;
  ks: number;
  costco: number;
  other: number;
  to_buy: number;
  bought: number;
}

/** `getTrip`'s trip. */
export interface Trip {
  id: string;
  status: 'open' | 'closed';
  through: string;
  created: string;
  closed_at: string;
  meals: TripMeal[];
  items: TripItem[];
  counts: TripCounts;
  unmatched: { plan_id: string; recipe_name: string; line_id: string; text: string }[];
  /** #719: meals planned after the list was made, inside its dates; [] for a closed trip. */
  late_meals?: LateMeal[];
}

/** A `getTrips` row, for "Last trip". */
export interface TripSummary {
  id: string;
  status: 'open' | 'closed';
  through: string;
  created: string;
  closed_at: string;
  items: number;
  bought: number;
  stores: TripStore[];
}

export interface StartTripInput {
  /** The sheet's own id, so a double tap or a retry builds one trip. */
  id: string;
  through: string;
  plan_ids: string[];
  today: string;
  dry_run: boolean;
}

export interface StartTripResult {
  trip: Trip;
  written: boolean;
  dry_run: boolean;
}

export interface TripItemChange {
  choice?: Exclude<TripChoice, ''>;
  bought?: boolean;
  /** #719: the buying amount, free text; '' clears it. */
  buy?: string;
}

/** #719: what `addToTrip` adds: exactly one of these. */
export type AddToTripInput = { food_id: string } | { text: string } | { late_meals: true; today: string };

export interface AddToTripResult {
  trip: Trip;
  /** Foods newly on the list. */
  added: string[];
  /** Foods already on the list whose lines grew. */
  joined: string[];
  /** Plan ids put on the trip. */
  meals: string[];
  food: { id: string; name: string; created: boolean; matched_existing: boolean } | null;
}

export interface TripItemResult {
  item: TripItem;
  remembered?: boolean;
}

/** A new meal as the app plans it, always with its own id so a retry leaves one row. */
export type PlanEntryInput = { id: string; date: string; slot: Slot } & ({ recipe_id: string } | { note: string });

/** What `movePlanEntry` changes. */
export interface PlanMove {
  date?: string;
  slot?: Slot;
  note?: string;
}

/** What the app sends `logFood` for a recipe (#708's finish screen). */
export interface RecipeLogEntry {
  id?: string;
  date: string;
  slot: Slot;
  recipe_id: string;
  qty: number;
  unit: 'serving';
}

// ---- #712: the food log

/** What the app sends `logFood`: a food in one of its serving names or `g`, or a recipe in servings. Always its own id. */
export type LogEntryInput =
  RecipeLogEntry | { id?: string; date: string; slot: Slot; food_id: string; qty: number; unit: string };

/**
 * A FoodLog row. `kcal`…`fat_g` and `partial` are the snapshot the API stored when the entry was written: null is
 * unknown (a food or recipe with no nutrition), never 0. `grams` is null for a recipe.
 */
export interface FoodLogEntry extends Extras {
  id: string;
  date: string;
  slot: Slot;
  food_id: string;
  recipe_id: string;
  qty: number;
  unit: string;
  grams: number | null;
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  partial: boolean;
  source: 'app' | 'mcp';
  logged_at: string;
  created: string;
  updated: string;
  /** #878: entries added together share a `gr_` group id and its heading; all four are '' on an ungrouped entry. */
  group_id?: string;
  group_name?: string;
  /** #878: set when the entry came from a usual, and the usual's line it filled. */
  usual_id?: string;
  usual_line_id?: string;
  /** #953: an estimate (a meal logged by its totals) has a `name` and no `food_id` or `recipe_id`; both are '' on any other entry. */
  name?: string;
  description?: string;
}

/**
 * What the app sends `logEstimate` (#953): a meal by its totals. The four macros are required; each of the seven
 * is a number or left out. `id` is the sheet's own, so a retry leaves one entry.
 */
export interface EstimateInput extends Extras {
  id?: string;
  date: string;
  slot: Slot;
  name: string;
  description?: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

/** What `updateLogEntry` changes. Only an amount, unit or food change re-snapshots; a slot change keeps the numbers. */
export interface LogEntryChange extends Extras {
  slot?: Slot;
  /** #953: for an estimate only, in place of an amount. A seven sent as null is cleared. */
  name?: string;
  description?: string;
  kcal?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  qty?: number;
  unit?: string;
  /** #878: a swap. The entry keeps its group and its usual line; the snapshot is worked out again. */
  food_id?: string;
}

/**
 * One day of `getFoodLogTotals`, the read Thrive's Day screen relies on (#714). A sum covers the entries that have
 * it, to 0.1, and is null only when no entry that day does. `partial` means the true total is higher.
 */
export interface FoodLogDay extends Extras {
  date: string;
  entries: number;
  /** Entries whose snapshot is blank. */
  unknown_entries: number;
  /** #755: for each of the seven, the entries with calories but not that value. */
  unknown?: ExtraCounts;
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  partial: boolean;
  /**
   * #865: one object per meal with an entry that date, in meal order; present only when asked (`by_meal`). A meal
   * is summed by the same rules as the day, so the day may differ from the sum of its rounded meals by 0.1.
   */
  meals?: FoodLogMeal[];
}

/** A meal of a day in `getFoodLogTotals` with `by_meal` (#865): a day's fields without `date`, plus its slot. */
export interface FoodLogMeal extends Omit<FoodLogDay, 'date' | 'meals'> {
  slot: Slot;
}

/** `getFoodLogTotals`: a date with nothing logged is absent from `days`, never present with zeros. */
export interface FoodLogTotals {
  from: string | null;
  to: string | null;
  days: FoodLogDay[];
}

// ---- usuals, groups, copy and combos (epic #876). Shapes follow the API issues #877, #878 and #879.

/** One food a pick-one line can log, with its own amount (#877). `unit` is one of the food's servings, or `g`. */
export interface UsualOption {
  food_id: string;
  qty: number;
  unit: string;
}

/**
 * A usual's line (#877). An Always line has `food_id`, `qty` and `unit` and no `options`; a pick-one has `options`
 * (2 to 12, distinct foods) and blank `food_id`, `qty` and `unit`. `last_pick` is the option logged last time, the
 * default next time ('' means the first). `swaps` (#878) counts the foods that replaced this line in the log.
 */
export interface UsualLine {
  line_id: string;
  position: number;
  food_id: string;
  qty: number | null;
  unit: string;
  options: UsualOption[] | null;
  last_pick: string;
  /** #942: blank = every time, `in` = usually (on by default), `out` = sometimes (off by default). */
  optional?: UsualOptional;
  swaps: { food_id: string; count: number }[];
}

/** How often a usual's line is eaten (#942). */
export type UsualOptional = '' | 'in' | 'out';

/** The usual as it starts: Always lines plus each pick-one's `last_pick`, computed by the API. `partial` means a food lacks nutrition. */
export interface UsualStart extends PerServing {
  partial: boolean;
}

/** `getUsuals` and `getUsual` (#877): a usual with its lines, use counts and starting nutrition. */
export interface Usual {
  id: string;
  name: string;
  slot: Slot;
  created: string;
  updated: string;
  lines: UsualLine[];
  /** Distinct groups logged from it, and the latest date; 0 and null until used. */
  used_count: number;
  last_used: string | null;
  start: UsualStart;
}

/** A line as `upsertUsual` takes it. A `line_id` sent is kept; a new line is numbered after the highest used. */
export interface UsualLineInput {
  line_id?: string;
  food_id?: string;
  qty?: number;
  unit?: string;
  options?: UsualOption[];
  last_pick?: string;
  optional?: UsualOptional;
}

/** `upsertUsual`: creates or replaces the usual and all its lines. The app sends its own `us_` id so a retry leaves one. */
export interface UsualInput {
  id?: string;
  name: string;
  slot: Slot;
  lines: UsualLineInput[];
}

/** `logUsual` (#878): `picks` maps a pick-one line to the food chosen; absent means its `last_pick`. */
export interface LogUsualInput {
  usual_id: string;
  date: string;
  slot: Slot;
  picks?: Record<string, string | null>;
}

/** `logGroup` (#878): 1 to 30 foods under a new group with no usual. */
export interface LogGroupInput {
  date: string;
  slot: Slot;
  name: string;
  items: { food_id: string; qty: number; unit: string }[];
}

/** What `logUsual` and `logGroup` answer: the entries, in line order, and their shared group. */
export interface LogGroupResult {
  entries: FoodLogEntry[];
  group_id: string;
}

/** One item of `logMeal` (#930): a food or a recipe, and the group it is logged under, if any. */
export type LogMealItem = { id?: string; qty: number; unit: string; group?: LogMealGroup } & (
  { food_id: string; recipe_id?: undefined } | { recipe_id: string; food_id?: undefined }
);

/** Items with the same `key` share one new group named `name`; a group holds foods, not recipes. */
export interface LogMealGroup {
  key: string;
  name: string;
  usual_id?: string;
  usual_line_id?: string;
}

/** `logMeal` (#930): 1 to 30 items in one write, in order. The same ids sent again write nothing new. */
export interface LogMealInput {
  date: string;
  slot: Slot;
  items: LogMealItem[];
}

/** What `logMeal` answers: the entries in the order sent, and each `group.key`'s new group id. */
export interface LogMealResult {
  entries: FoodLogEntry[];
  group_ids: Record<string, string>;
}

/** `copyMeal` (#878): every entry of one meal, or only one group's, added after the target meal's. */
export interface CopyMealInput {
  from_date: string;
  from_slot: Slot;
  group_id?: string;
  to_date: string;
  to_slot: Slot;
}

/** `setLogGroup` (#878): `null` ungroups; an object groups under a new id, matching a usual's lines when `usual_id` is given. */
export type LogGroupChange = null | { name: string; usual_id?: string };

/** A combo line: one food, or a pick-one with its default (#879). */
export type ComboLine =
  | { food_id: string; qty: number; unit: string; options?: undefined }
  | { options: { food_id: string; qty: number; unit: string }[]; default: string; food_id?: undefined };

/** A food set found in the log (#879). Derived on every read, never stored. */
export interface Combo {
  /** Sorted fixed food ids joined with `+`, then `|` and the sorted option ids joined with `/`. */
  key: string;
  name: string;
  slot: Slot;
  meals: number;
  last_date: string;
  lines: ComboLine[];
  meal_dates: { date: string; slot: Slot }[];
}

/** The count after each detection step, for the Library explainer (#879). */
export interface ComboStats {
  meals: number;
  sets: number;
  kept: number;
  after_inner: number;
  joined: number;
  covered: number;
  hidden: number;
  returned: number;
}

/** `getCombos` (#879). */
export interface CombosResult {
  combos: Combo[];
  stats: ComboStats;
}

/** `getCombos` filters: `days` defaults to 60 on the API. */
export interface ComboQuery {
  slot?: Slot;
  days?: number;
  limit?: number;
}

/** A RecipeLines row. */
export interface RecipeLine {
  recipe_id: string;
  line_id: string;
  position: number;
  section: string;
  text: string;
  qty: number | null;
  unit: string;
  food_id: string;
  grams: number | null;
  optional: boolean;
}

/** One line of a recipe saved from logged entries (#788): the entry's food at its logged amount and grams. */
export interface NewRecipeLine {
  text: string;
  qty: number;
  unit: string;
  food_id: string;
  grams: number | null;
}

/** `upsertRecipe` with the app's own `rc_` id, creating a recipe with lines and no steps (#788). */
export interface NewRecipeInput {
  id: string;
  name: string;
  servings: number;
  notes: string;
  lines: NewRecipeLine[];
}

/** A Steps row. */
export interface Step {
  recipe_id: string;
  position: number;
  section: string;
  name: string;
  text: string;
}

/** `getRecipe`: the summary plus lines (with resolved grams) and steps. */
export interface RecipeDetail extends RecipeSummary {
  lines: (RecipeLine & { resolved_grams: number | null; reason: MissingReason | '' })[];
  steps: Step[];
  /** #711: the walkthrough document, or null with none. */
  walkthrough?: Walkthrough | null;
  /** #711: the API's check of it against the current lines; null with none. */
  walkthrough_check?: { ok: boolean; problems: string[]; warnings?: string[] } | null;
}

// ---- walkthroughs (#711): format 1, as forage/docs/design/711-walkthroughs.md defines it

/** `{line, share?}` (a recipe line and the share of it, default 1) or `{prep}` (a prep group's id). */
export type WalkthroughUse = { line: string; share?: number } | { prep: string };

export interface WalkthroughClock {
  min: number;
  label: string;
}

export interface PrepGroup {
  id: string;
  title: string;
  /** `start`, or the id of the cook step with a wait during which it is done. */
  when: string;
  uses?: WalkthroughUse[];
  tasks: string[];
  makes: string;
}

export interface CookStep {
  id: string;
  title: string;
  do: string;
  uses?: WalkthroughUse[];
  heat?: string;
  lookFor?: string;
  timer?: WalkthroughClock;
  wait?: WalkthroughClock;
  meanwhile?: string[];
}

export interface Walkthrough {
  format: 1;
  recipe: string;
  note?: string;
  equipment?: string[];
  prep: PrepGroup[];
  cook: CookStep[];
}

// ---- import (#706)

export type ImportFlag = 'range' | 'to_taste' | 'package' | 'alternative' | 'no_qty';

/** A structured line a caller sends. `name` is only for matching and learning. */
export interface StructuredLine {
  text: string;
  qty?: number | null;
  unit?: string;
  name?: string;
  note?: string;
  food_id?: string;
  grams?: number | null;
  section?: string;
  optional?: boolean;
}

export interface StructuredRecipe {
  name: string;
  servings?: number | null;
  total_min?: number | null;
  source_url?: string;
  notes?: string;
  lines: (string | StructuredLine)[];
  steps: (string | { text: string; section?: string; name?: string })[];
}

/** Exactly one input; `url` may come with `jsonld` as its source. */
export type ImportInput =
  { url: string } | { jsonld: string[]; url?: string } | { text: string } | { recipe: StructuredRecipe };

export interface ImportLine {
  line_id: string;
  section: string;
  text: string;
  qty: number | null;
  unit: string;
  name: string;
  note: string;
  grams: number | null;
  optional: boolean;
  flags: ImportFlag[];
  food_id: string;
  match: 'exact' | 'alias' | null;
  suggestions: Suggestion[];
}

/** A library food, or (#707) a starter food not yet in the library. */
export type Suggestion =
  { food_id: string; name: string; starter_id?: undefined } | { starter_id: string; name: string; food_id?: undefined };

export interface ImportPreview {
  recipe: {
    name: string;
    source_url: string;
    source_site: string;
    servings: number | null;
    total_min: number | null;
    notes: string;
  };
  lines: ImportLine[];
  steps: { position: number; section: string; name: string; text: string }[];
  nutrition: Nutrition;
  duplicate_of: { id: string; name: string } | null;
  needs: ('name' | 'servings' | 'lines')[];
}

/** Why an import read or save failed. The app keys its copy on these, never on the API's text. */
export type ImportCode = 'bad_url' | 'blocked' | 'unreachable' | 'no_recipe' | 'too_large' | 'duplicate' | 'incomplete';

/** The unit vocabulary of #703, for the line editor. */
export const UNITS = [
  'g',
  'kg',
  'oz',
  'lb',
  'tsp',
  'tbsp',
  'cup',
  'fl oz',
  'ml',
  'l',
  'clove',
  'can',
  'slice',
  'large',
  'medium',
  'small',
  'stick',
  'sprig',
  'bunch',
  'head',
  'stalk',
  'piece',
  'package',
  'jar',
] as const;
