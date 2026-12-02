// The food log (#703, #712). Each entry is a food, a recipe or (#953) an estimate: exactly one. Its
// kcal, protein, carbs, fat and partial are a snapshot the API computes when
// the entry is written, and recomputes only when that entry's amount, unit or
// food changes (#712): changing a food or a recipe later does not rewrite past
// days, and moving an entry to another meal keeps its numbers. Blank means
// unknown. logFood and updateLogEntry take `dry_run`: the entry as it would be
// stored, nothing written, which is the app's amount preview. #755's seven
// nutrients are part of the snapshot, by the same rule. An estimate (#953) is a
// meal logged by its totals: a `name`, an optional `description` and numbers
// typed in, with no food or recipe behind them, so nothing recomputes them.

function getFoodLog(params) {
  var range = dateRange(params);
  return listRecords('FoodLog', function (e) { return inRange(e.date, range); })
    .sort(function (a, b) {
      return a.date === b.date ? SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.logged_at.localeCompare(b.logged_at)
        : a.date.localeCompare(b.date);
    });
}

/**
 * The daily totals, the one contract Thrive's Day screen reads (#712, #714):
 * `{ from, to, days: [{ date, entries, unknown_entries, kcal, protein_g,
 * carbs_g, fat_g, partial }] }`, oldest first. A date with no entries is absent,
 * never present with zeros. A sum covers the entries that have the value and is
 * null only when none on the date does; `unknown_entries` counts entries whose
 * snapshot is blank; partial when any entry is partial or unknown. To 0.1.
 *
 * #755 adds the seven (`satfat_g` ... `added_sugars_g`), each summed over the
 * entries that have it and null when none does, and `unknown: { satfat_g, ...
 * }`, for each the entries with a kcal but not that value. They change none
 * of the fields above, `partial` included.
 *
 * #865: `by_meal` (true or "true") adds `meals` to each day, last, one object
 * per slot with an entry that date, in SLOTS order, with the day's fields
 * minus `date` and plus `slot`, accumulated by the same functions. The day
 * stays the sum over its entries, rounded once. Without it nothing changes.
 */
function getFoodLogTotals(params) {
  var range = dateRange(params);
  var byMeal = params && (params.by_meal === true || params.by_meal === 'true');
  var byDate = {};
  getFoodLog(params).forEach(function (e) {
    var day = byDate[e.date] = byDate[e.date] || newTotals('date', e.date);
    addToTotals(day, e);
    if (byMeal) {
      var meals = day.meals = day.meals || [];
      var meal = null;
      meals.forEach(function (m) { if (m.slot === e.slot) meal = m; });
      if (!meal) meals.push(meal = newTotals('slot', e.slot));
      addToTotals(meal, e);
    }
  });
  var days = Object.keys(byDate).sort().map(function (d) {
    var day = byDate[d];
    roundTotals(day);
    if (day.meals) {
      // SLOTS order; a slot from before a rename is kept, after the known ones, in first-seen order.
      var seen = day.meals;
      var known = SLOTS.map(function (s) { return seen.filter(function (m) { return m.slot === s; })[0]; })
        .filter(function (m) { return m; });
      var other = seen.filter(function (m) { return SLOTS.indexOf(m.slot) === -1; });
      day.meals = known.concat(other);
      day.meals.forEach(roundTotals);
    }
    return day;
  });
  return { from: range.from || null, to: range.to || null, days: days };
}

/** An empty accumulator for a day (`date`) or one of its meals (`slot`); both share the rules below (#865). */
function newTotals(keyName, keyValue) {
  var t = {};
  t[keyName] = keyValue;
  t.entries = 0; t.unknown_entries = 0;
  t.kcal = null; t.protein_g = null; t.carbs_g = null; t.fat_g = null; t.partial = false;
  EXTRA_NUTRIENTS.forEach(function (x) { t[x.key] = null; });
  t.unknown = extraNutrientMap(0);
  return t;
}

/** Add one entry: the unknown, partial and sum rules, once, for a day and a meal alike. */
function addToTotals(t, e) {
  t.entries++;
  if (e.kcal === null) t.unknown_entries++;
  ['kcal', 'protein_g', 'carbs_g', 'fat_g'].forEach(function (f) {
    if (e[f] !== null) t[f] = (t[f] || 0) + e[f];
  });
  if (e.partial || e.kcal === null) t.partial = true;
  EXTRA_NUTRIENTS.forEach(function (x) {
    if (e[x.key] !== null) t[x.key] = (t[x.key] || 0) + e[x.key];
    else if (e.kcal !== null) t.unknown[x.key]++;
  });
}

function roundTotals(t) {
  ['kcal', 'protein_g', 'carbs_g', 'fat_g'].forEach(function (f) { t[f] = round1(t[f]); });
  EXTRA_NUTRIENTS.forEach(function (x) { t[x.key] = round1(t[x.key]); });
}

/**
 * Log a food or a recipe. Payload `{ id?, date, slot, food_id | recipe_id,
 * qty, unit, dry_run? }`: a food's unit is one of its serving names or `g`; a
 * recipe's is `serving`. The same `id` again replaces that entry, so a retry
 * leaves one. `dry_run: true` answers the entry as it would be stored.
 */
function logFood(payload, caller) {
  if (!payload || typeof payload !== 'object') throw new Error('payload must be a log entry');
  var id = idFor(payload.id, ID_PREFIXES.log);
  var existing = getRecord('FoodLog', { id: id });
  return writeLogEntry(existing, payload, id, caller, isDryRun(payload));
}

/**
 * Log an estimate (#953): a meal by its totals, with no food or recipe. Payload
 * `{ id?, date, slot, name, description?, kcal, protein_g, carbs_g, fat_g,
 * <the seven>?, dry_run? }`. The same `id` again replaces that entry, so a
 * retry leaves one. Answers the entry as stored, or as it would be on a dry run.
 */
function logEstimate(payload, caller) {
  if (!payload || typeof payload !== 'object') throw new Error('payload must be an estimate');
  if (cell(payload.food_id).trim() || cell(payload.recipe_id).trim()) {
    throw new Error('an estimate has no food_id or recipe_id: log a food or a recipe with logFood');
  }
  requireString('name', payload.name);
  var id = idFor(payload.id, ID_PREFIXES.log);
  var existing = getRecord('FoodLog', { id: id });
  if (existing && !isEstimate(existing)) throw new Error('Log entry "' + id + '" is not an estimate');
  return writeLogEntry(existing, payload, id, caller, isDryRun(payload));
}

/** An entry with a name and neither a food nor a recipe (#953). */
function isEstimate(entry) {
  return !!cell(entry.name).trim() && !cell(entry.food_id).trim() && !cell(entry.recipe_id).trim();
}

/** The fields an estimate's numbers are typed into: the four, then the seven (#953). */
var ESTIMATE_NUMBER_FIELDS = [
  'kcal', 'protein_g', 'carbs_g', 'fat_g',
  'satfat_g', 'transfat_g', 'cholesterol_mg', 'sodium_mg', 'fiber_g', 'sugars_g', 'added_sugars_g',
];

var MAX_ESTIMATE_NAME = 120;
var MAX_ESTIMATE_DESCRIPTION = 2000;

/**
 * Payload `{ id, changes: {date?, slot?, food_id?, recipe_id?, qty?, unit?}, dry_run? }`.
 * An estimate (#953) takes `name`, `description` and its numbers in `changes`
 * instead, with `date` and `slot`; a food or recipe entry refuses those.
 * The snapshot is recomputed, from the food or recipe as it is now, only when
 * the amount, the unit or the food or recipe differs from what is stored (#712).
 */
function updateLogEntry(payload, caller) {
  var id = requireString('id', payload && payload.id);
  var existing = getRecord('FoodLog', { id: id });
  if (!existing) throw new Error('Log entry "' + id + '" not found');
  var changes = (payload && payload.changes) || {};
  var estimateFields = ['name', 'description'].concat(ESTIMATE_NUMBER_FIELDS);
  var sent = function (f) { return has(changes, f) && changes[f] !== undefined; };
  if (isEstimate(existing)) {
    ['food_id', 'recipe_id'].forEach(function (f) {
      if (sent(f) && cell(changes[f]).trim()) throw new Error('an estimate cannot be given a ' + f + ': it is not a food or a recipe');
    });
    ['qty', 'unit'].forEach(function (f) {
      if (sent(f) && cell(changes[f]) !== cell(existing[f])) throw new Error('an estimate has no ' + f + ' to change');
    });
    var kept = {};
    ['date', 'slot'].concat(estimateFields).forEach(function (f) { kept[f] = sent(f) ? changes[f] : existing[f]; });
    if (sent('name')) requireString('name', changes.name);
    return writeLogEntry(existing, kept, id, caller, isDryRun(payload));
  }
  estimateFields.forEach(function (f) {
    if (sent(f)) throw new Error(f + ' can be changed only on an estimate: this entry is a ' + (existing.food_id ? 'food' : 'recipe'));
  });
  var merged = {};
  ['date', 'slot', 'food_id', 'recipe_id', 'qty', 'unit'].forEach(function (f) {
    merged[f] = has(changes, f) ? changes[f] : existing[f];
  });
  // Switching between a food and a recipe clears the other side.
  if (has(changes, 'food_id') && !has(changes, 'recipe_id') && cell(changes.food_id)) merged.recipe_id = '';
  if (has(changes, 'recipe_id') && !has(changes, 'food_id') && cell(changes.recipe_id)) merged.food_id = '';
  return writeLogEntry(existing, merged, id, caller, isDryRun(payload));
}

/** `dry_run` as the app and the Worker send it: true, or the text "true". */
function isDryRun(payload) {
  return !!payload && (payload.dry_run === true || payload.dry_run === 'true');
}

/** Whether an edit leaves the snapshot's inputs as stored: the same food or recipe, amount and unit. */
function sameAmount(existing, entry) {
  return existing.food_id === entry.food_id && existing.recipe_id === entry.recipe_id &&
    existing.qty === entry.qty && existing.unit === entry.unit;
}

/**
 * #880: an edit that keeps the entry's stored unit, on a food that has since
 * renamed or dropped that serving, still means what it did: the grams a unit
 * is worth come from the entry itself, stored grams over stored qty. Null
 * otherwise, so a unit the entry never had is refused as before.
 */
function keptGramsPerUnit(existing, entry) {
  if (!existing || existing.food_id !== entry.food_id || existing.unit !== entry.unit) return null;
  if (!existing.grams || !existing.qty) return null;
  return existing.grams / existing.qty;
}

var SNAPSHOT_FIELDS = [
  'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'partial',
  // #755: the seven, written with the rest and kept with them. An entry from before has them blank.
  'satfat_g', 'transfat_g', 'cholesterol_mg', 'sodium_mg', 'fiber_g', 'sugars_g', 'added_sugars_g',
];

var GROUP_FIELDS = ['group_id', 'group_name', 'usual_id', 'usual_line_id'];

/**
 * `opts` (#878, both optional): `group`, the four group fields a new entry
 * starts with (an existing entry keeps its own, whatever an edit says), and
 * `from`, an entry this one is a copy of, whose stored grams per unit stand in
 * for a serving the food has since renamed (#880's rule, for copyMeal).
 */
function writeLogEntry(existing, fields, id, caller, dryRun, opts) {
  opts = opts || {};
  var entry = {
    id: id,
    date: validateDate('date', fields.date),
    slot: validateEnum('slot', fields.slot, SLOTS),
    food_id: cell(fields.food_id).trim(),
    recipe_id: cell(fields.recipe_id).trim(),
    qty: optionalNumber('qty', fields.qty, { positive: true }),
    unit: cell(fields.unit).trim(),
    name: cell(fields.name).trim(),
    description: cell(fields.description).trim(),
  };
  var kinds = [entry.food_id, entry.recipe_id, entry.name].filter(function (k) { return !!k; }).length;
  if (kinds !== 1) throw new Error('a log entry has exactly one of food_id, recipe_id and name');
  if (entry.name && entry.qty === null) entry.qty = 1;
  if (entry.qty === null) throw new Error('qty is required');
  if (entry.description && !entry.name) throw new Error('description is only for an estimate');

  // The food or recipe must still exist even when the stored numbers are kept.
  var snapshot;
  if (entry.name) {
    snapshot = estimateSnapshot(entry, fields);
  } else if (entry.food_id) {
    var food = getRecord('Foods', { id: entry.food_id });
    if (!food) throw new Error('food_id "' + entry.food_id + '" is not a food');
    if (!entry.unit) throw new Error('unit is required: one of the food\'s servings, or g');
    snapshot = existing && sameAmount(existing, entry) ? existing
      : foodEntryNutrition(food, entry.qty, entry.unit, keptGramsPerUnit(existing || opts.from, entry));
  } else {
    var recipe = getRecord('Recipes', { id: entry.recipe_id });
    if (!recipe) throw new Error('recipe_id "' + entry.recipe_id + '" is not a recipe');
    if (entry.unit && entry.unit !== 'serving') throw new Error('a recipe is logged in servings: unit is serving');
    entry.unit = 'serving';
    if (existing && sameAmount(existing, entry)) {
      snapshot = existing;
    } else {
      var lines = sortLines(listRecords('RecipeLines', function (l) { return l.recipe_id === recipe.id; }));
      snapshot = recipeEntryNutrition(recipeNutrition(lines, recipe.servings, foodsById()), entry.qty);
    }
  }

  SNAPSHOT_FIELDS.forEach(function (f) { entry[f] = snapshot[f]; });
  GROUP_FIELDS.forEach(function (f) { entry[f] = existing ? cell(existing[f]) : cell(opts.group && opts.group[f]); });
  entry.source = existing ? existing.source : callerSource(caller);
  var now = isoNow();
  entry.logged_at = existing ? existing.logged_at : now;
  entry.created = existing ? existing.created : now;
  entry.updated = now;
  if (dryRun) return entry;
  return upsertRecord('FoodLog', entry);
}

/**
 * An estimate's entry fields, checked (#953): the name and description's lengths, the four
 * macros required and the seven optional, each a number of at least 0, the seven inside what
 * contains them (the rules `upsertFood` applies), stored as sent to 0.1. Sets `qty` 1 and
 * `unit` `estimate`; there is no amount, so no grams, and nothing makes it partial.
 */
function estimateSnapshot(entry, fields) {
  if (entry.name.length > MAX_ESTIMATE_NAME) throw new Error('name must be at most ' + MAX_ESTIMATE_NAME + ' characters');
  if (entry.description.length > MAX_ESTIMATE_DESCRIPTION) {
    throw new Error('description must be at most ' + MAX_ESTIMATE_DESCRIPTION + ' characters');
  }
  entry.qty = 1;
  entry.unit = 'estimate';
  var snapshot = { grams: null, partial: false };
  var raw = {};
  ESTIMATE_NUMBER_FIELDS.forEach(function (f, i) {
    var n = optionalNumber(f, fields[f], { min: 0 });
    if (n === null && i < 4) throw new Error(f + ' is required');
    raw[f] = n;
    snapshot[f] = round1(n);
  });
  var names = {
    satfat: 'satfat_g', transfat: 'transfat_g', fat: 'fat_g', fiber: 'fiber_g', carbs: 'carbs_g',
    sugars: 'sugars_g', added: 'added_sugars_g', cholesterol: 'cholesterol_mg', sodium: 'sodium_mg',
  };
  var problem = extraNutrientProblem(function (f) { return raw[f]; }, names, '');
  if (problem) throw new Error(problem);
  return snapshot;
}

/**
 * Payload `{ id }`, or `{ ids: [...] }` (1 to 50, #878): all or none, so one
 * that does not exist is refused, naming it, and nothing is deleted.
 */
function deleteLogEntry(payload) {
  if (payload && has(payload, 'ids') && payload.ids !== undefined && payload.ids !== null) {
    var ids = logEntryIds(payload.ids);
    var found = {};
    listRecords('FoodLog', function (e) { return ids.indexOf(e.id) !== -1; }).forEach(function (e) { found[e.id] = true; });
    var missing = ids.filter(function (i) { return !found[i]; });
    if (missing.length) {
      throw new Error((missing.length === 1 ? 'Log entry "' + missing[0] + '" not found'
        : 'Log entries not found: ' + missing.join(', ')) + '. Nothing was deleted');
    }
    deleteRecordsWhere('FoodLog', function (e) { return ids.indexOf(e.id) !== -1; });
    return { ids: ids, deleted: true };
  }
  var id = requireString('id', payload && payload.id);
  if (!deleteRecord('FoodLog', { id: id })) throw new Error('Log entry "' + id + '" not found');
  return { id: id, deleted: true };
}

var MAX_LOG_IDS = 50;

/** `ids` checked: a list of 1 to 50 entry ids, repeats dropped. */
function logEntryIds(raw) {
  if (!Array.isArray(raw)) throw new Error('ids must be a list');
  var ids = unique(raw.map(function (i) { return requireString('ids', cell(i).trim()); }));
  if (ids.length < 1 || ids.length > MAX_LOG_IDS) throw new Error('ids must have 1 to ' + MAX_LOG_IDS + ' entries, not ' + ids.length);
  return ids;
}

/** `app` for the app's token, `mcp` for the key. */
function callerSource(caller) {
  return caller && caller.mode === 'token' ? 'app' : 'mcp';
}

function dateRange(params) {
  params = params || {};
  return { from: validateDate('from', params.from, true), to: validateDate('to', params.to, true) };
}

function inRange(date, range) {
  return (!range.from || date >= range.from) && (!range.to || date <= range.to);
}
