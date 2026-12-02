// The Forage Sheet's layout (#703). Each `<TAB>_FIELDS` array is the only
// definition of its tab: the migration writes its header from it and the row
// layer maps cells by it. Columns are appended, never moved: agents, the API
// and the Worker read tabs by column position.
//
// `TABS` adds what the row layer needs beyond the order: the key columns, and
// the kind of each non-text column. A field not named in `kinds` is text.
//   num  — a number, or blank (unknown). Blank is never read back as 0.
//   bool — stored TRUE or blank.
//   json — one cell of JSON text.

var TIMEZONE = 'America/Denver';

/** A `payload` longer than this is refused, which keeps a cell under Sheets' 50,000 limit. */
var MAX_PAYLOAD_CHARS = 45000;

var SCHEMA_VERSION = '8';

var FOOD_FIELDS = [
  'id', 'name', 'kind', 'brand', 'category',
  'kcal_100g', 'protein_100g', 'carbs_100g', 'fat_100g',
  'servings_json', 'buy_unit', 'buy_unit_plural', 'buy_unit_g',
  'usual_store', 'usually_have', 'regular', 'packs_json', 'last_buy', 'last_bought_on',
  'never_shop', 'source', 'source_ref', 'verified', 'barcode', 'created', 'updated',
  // #755: the seven optional values beyond the core four, per 100 g.
  'satfat_100g', 'transfat_100g', 'cholesterol_mg_100g', 'sodium_mg_100g', 'fiber_100g', 'sugars_100g',
  'added_sugars_100g',
  // #880: a short name for tight places, at most 20 characters, blank for none.
  'short_name',
];

var RECIPE_FIELDS = [
  'id', 'name', 'source_url', 'source_site', 'servings', 'total_min', 'notes', 'created', 'updated',
];

var RECIPE_LINE_FIELDS = [
  'recipe_id', 'line_id', 'position', 'section', 'text', 'qty', 'unit', 'food_id', 'grams', 'optional',
];

var STEP_FIELDS = ['recipe_id', 'position', 'section', 'name', 'text'];

var WALKTHROUGH_FIELDS = ['recipe_id', 'format', 'walkthrough_json', 'updated'];

var PLAN_FIELDS = ['id', 'date', 'slot', 'recipe_id', 'note', 'trip_id', 'created', 'updated'];

var TRIP_FIELDS = ['id', 'status', 'through', 'created', 'closed_at'];

var TRIP_ITEM_FIELDS = ['trip_id', 'food_id', 'lines_json', 'mine', 'choice', 'suggested', 'buy', 'bought'];

var FOOD_LOG_FIELDS = [
  'id', 'date', 'slot', 'food_id', 'recipe_id', 'qty', 'unit', 'grams',
  'kcal', 'protein_g', 'carbs_g', 'fat_g', 'partial', 'source', 'logged_at', 'created', 'updated',
  // #755: the seven in the snapshot.
  'satfat_g', 'transfat_g', 'cholesterol_mg', 'sodium_mg', 'fiber_g', 'sugars_g', 'added_sugars_g',
  // #878: entries added together share a group (`group_id`, with its heading `group_name`); `usual_id` and
  // `usual_line_id` say which usual, and which of its lines, an entry came from. All four blank when ungrouped.
  'group_id', 'group_name', 'usual_id', 'usual_line_id',
  // #953: an estimate (a meal logged by its totals, with no food or recipe) has a `name` and, optionally, a
  // `description`. Both blank on a food or recipe entry and on every row from before.
  'name', 'description',
];

/** #877: a usual, and its lines. A line is Always (food, qty, unit) or a pick-one (`options_json`). */
var USUAL_FIELDS = ['id', 'name', 'slot', 'created', 'updated'];

var USUAL_LINE_FIELDS = ['usual_id', 'line_id', 'position', 'food_id', 'qty', 'unit', 'options_json', 'last_pick', 'optional'];

var COOK_FIELDS = ['id', 'recipe_id', 'date', 'rating', 'note', 'plan_id', 'created'];

var CONFIG_FIELDS = ['key', 'value', 'updated'];

/**
 * #713: one row per sheet row a key-caller write created, changed or deleted.
 * `row_key` is the row's key fields as JSON; `before` and `after` are the
 * whole row, field to display text, blank for a row that did not exist.
 */
var CHANGE_LOG_FIELDS = ['logged_at', 'call_id', 'action', 'tab', 'row_key', 'before', 'after'];

/** Every tab, in the order `ensureSchema` creates them. */
var TABS = {
  Foods: {
    fields: FOOD_FIELDS,
    key: ['id'],
    kinds: {
      kcal_100g: 'num', protein_100g: 'num', carbs_100g: 'num', fat_100g: 'num',
      servings_json: 'json', buy_unit_g: 'num', usually_have: 'bool', regular: 'bool',
      packs_json: 'json', never_shop: 'bool', verified: 'bool',
      satfat_100g: 'num', transfat_100g: 'num', cholesterol_mg_100g: 'num', sodium_mg_100g: 'num',
      fiber_100g: 'num', sugars_100g: 'num', added_sugars_100g: 'num',
    },
  },
  Recipes: { fields: RECIPE_FIELDS, key: ['id'], kinds: { servings: 'num', total_min: 'num' } },
  RecipeLines: {
    fields: RECIPE_LINE_FIELDS,
    key: ['recipe_id', 'line_id'],
    kinds: { position: 'num', qty: 'num', grams: 'num', optional: 'bool' },
  },
  Steps: { fields: STEP_FIELDS, key: ['recipe_id', 'position'], kinds: { position: 'num' } },
  Walkthroughs: { fields: WALKTHROUGH_FIELDS, key: ['recipe_id'], kinds: { format: 'num', walkthrough_json: 'json' } },
  Plan: { fields: PLAN_FIELDS, key: ['id'], kinds: {} },
  Trips: { fields: TRIP_FIELDS, key: ['id'], kinds: {} },
  TripItems: {
    fields: TRIP_ITEM_FIELDS,
    key: ['trip_id', 'food_id'],
    kinds: { lines_json: 'json', mine: 'bool', suggested: 'bool', bought: 'bool' },
  },
  FoodLog: {
    fields: FOOD_LOG_FIELDS,
    key: ['id'],
    kinds: {
      qty: 'num', grams: 'num', kcal: 'num', protein_g: 'num', carbs_g: 'num', fat_g: 'num', partial: 'bool',
      satfat_g: 'num', transfat_g: 'num', cholesterol_mg: 'num', sodium_mg: 'num', fiber_g: 'num', sugars_g: 'num',
      added_sugars_g: 'num',
    },
  },
  Cooks: { fields: COOK_FIELDS, key: ['id'], kinds: { rating: 'num' } },
  Config: { fields: CONFIG_FIELDS, key: ['key'], kinds: {} },
  MCPChangeLog: { fields: CHANGE_LOG_FIELDS, key: ['call_id', 'tab', 'row_key'], kinds: {} },
  Usuals: { fields: USUAL_FIELDS, key: ['id'], kinds: {} },
  UsualLines: {
    fields: USUAL_LINE_FIELDS,
    key: ['usual_id', 'line_id'],
    kinds: { position: 'num', qty: 'num', options_json: 'json' },
  },
};

var TAB_ORDER = [
  'Foods', 'Recipes', 'RecipeLines', 'Steps', 'Walkthroughs', 'Plan', 'Trips', 'TripItems', 'FoodLog', 'Cooks',
  'Config', 'MCPChangeLog', 'Usuals', 'UsualLines',
];

/** The prefix an API-made id gets, by entity. */
var ID_PREFIXES = { food: 'fd', recipe: 'rc', plan: 'pl', trip: 'tr', log: 'lg', cook: 'ck', usual: 'us', group: 'gr' };

var FOOD_KINDS = ['ingredient', 'packaged'];
var STORES = ['ks', 'costco', 'other'];
var FOOD_SOURCES = ['usda', 'off', 'label', 'manual'];
var SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'After dinner', 'Snacks'];
var TRIP_STATUSES = ['open', 'closed'];
var TRIP_CHOICES = ['have', 'ks', 'costco', 'other'];
var LOG_SOURCES = ['app', 'mcp'];
