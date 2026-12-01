// Entry point for the Forage Apps Script web app (#703).
//
// doGet and doPost share one handler over `e.parameter`. Apps Script fills it
// from a form-encoded POST body exactly as from a query string, so every
// caller may POST: `fetch` follows Apps Script's 302 as a GET, and both hops
// carry `Access-Control-Allow-Origin: *`. A POST is how a walkthrough's JSON
// fits. GET with a URL-encoded `payload` works for reads and small writes.
//
// Reads take filters as parameters; writes take `payload` JSON and answer with
// the row(s) as stored, after the API's derivation. Every answer is
// `{ success, data }` or `{ success: false, error, code? }`.
//
//   action=getFoods&key=...&q=onion          action=getFood&key=...&id=fd_1a2b3c4d
//   action=upsertFood&key=...&payload={"name":"Garlic","servings_json":[{"name":"clove","g":3}]}
//   action=setFoodWeight&key=...&payload={"food_id":"fd_1a2b3c4d","unit":"carton","grams":425.2}
//   action=lookupBarcode&key=...&code=0123456789012   — Open Food Facts, writes nothing (#707)
//   action=getStarterFoods&key=...&q=flour   action=addStarterFoods&key=...&payload={"ids":["flour-all-purpose"]}
//   action=getRecipes&key=...&q=chicken&sort=rating   — search and sort (#708)
//   action=getRecipe&key=...&id=rc_1a2b3c4d  — lines with resolved grams, steps, nutrition
//   action=getCooks&key=...&recipe_id=rc_1a2b3c4d   — newest first, with recipe_name
//   action=upsertCook&key=...&payload={"recipe_id":"rc_1a2b3c4d","rating":4}  — merges; no date is today
//   action=upsertRecipe&key=...&payload={"name":"Beef Stew","servings":6,"lines":[...],"steps":[...]}
//   action=computeNutrition&key=...&payload={"servings":6,"lines":[...]}   — not saved
//   action=importRecipe&key=...&payload={"url":"https://...","dry_run":true}  — the preview; false saves
//   action=getPlan&key=...&from=2026-11-01&to=2026-11-07&today=2026-11-01   — derived fields, not_on_trip (#709)
//   action=movePlanEntry&key=...&payload={"id":"pl_1a2b3c4d","date":"2026-11-03","slot":"Lunch"}
//   action=planWeek&key=...&payload={"entries":[{"date":"2026-11-03","slot":"Dinner","recipe_id":"rc_1"}],"dry_run":true}
//   action=getTrip&key=...                   — the open trip, or {"trip": null}; &id=tr_... for one (#718)
//   action=startTrip&key=...&payload={"through":"2026-11-07","plan_ids":["pl_1"],"dry_run":true}
//   action=setTripItem&key=...&payload={"food_id":"fd_1a2b3c4d","choice":"ks"}   — or "bought": true
//   action=closeTrip&key=...&payload={}      action=discardTrip&key=...&payload={}   — the open trip
//   action=addToTrip&key=...&payload={"text":"Paper towels"}   — or food_id, or "late_meals": true (#719)
//   action=removeTripItem&key=...&payload={"food_id":"fd_1a2b3c4d"}   — an added item with no meals (#719)
//   action=logFood&access_token=...&payload={"date":"2026-11-01","slot":"Dinner","recipe_id":"rc_1","qty":1}
//   action=logEstimate&access_token=...&payload={"date":"2026-11-26","slot":"Dinner","name":"Thanksgiving dinner","kcal":1850,"protein_g":95,"carbs_g":190,"fat_g":78}   — a meal by its totals (#953)
//   action=getFoodLogTotals&key=...&from=2026-11-01&to=2026-11-07
//   action=getUsuals&key=...&slot=Breakfast   action=getUsual&key=...&id=us_1a2b3c4d   — usuals with `start` nutrition (#877)
//   action=upsertUsual&key=...&payload={"name":"Oatmeal","slot":"Breakfast","lines":[...]}   action=deleteUsual&key=...&payload={"id":"us_1a2b3c4d"}
//   action=getCombos&key=...&slot=Snacks&days=60&limit=10   — food sets the log repeats (#879)
//   action=hideCombo&key=...&payload={"key":"fd_1+fd_2"}   action=unhideCombos&key=...&payload={"keys":["fd_1+fd_2"]}   — none: all
//   action=ensureSchema&key=...              — key-only: the 703 migration
//   action=getChangeLog&key=...&call_id=...&since=2026-11-01T00:00:00Z&limit=50   — key-only (#713)
//   action=undoCall&key=...&payload={"call_id":"abc123"}               — key-only; dry run unless confirm: true
//
// A key caller's write may carry `call_id` (1-64 of [A-Za-z0-9_-]) in its
// payload: every row it changes is logged in MCPChangeLog under that id, or
// under a new one when it sends none (#713).

/** Every response uses this shape, success, refusal and thrown error alike. */
function envelope(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * A failure. `code` is optional: `token_invalid`, `token_forbidden`,
 * `token_unavailable`, `not_permitted`, and the import's reasons (#706).
 * `extra` adds fields a caller acts on, such as `duplicate_of`.
 */
function fail(message, code, extra) {
  var result = { success: false, error: message };
  if (code) result.code = code;
  if (extra) Object.keys(extra).forEach(function (k) { result[k] = extra[k]; });
  return result;
}

/**
 * Parse `payload`, refusing one over MAX_PAYLOAD_CHARS before parsing: the
 * limit keeps a stored cell under Sheets' 50,000, and a truncated payload can
 * still parse into an object missing its last fields.
 */
function parsePayload(raw) {
  if (raw === undefined || raw === null || raw === '') return {};
  if (raw.length > MAX_PAYLOAD_CHARS) {
    throw new Error('payload is ' + raw.length + ' characters, over the ' + MAX_PAYLOAD_CHARS + ' limit');
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error('payload is not valid JSON');
  }
}

function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

/**
 * Authenticate, authorize, dispatch. The caller is resolved first, so an
 * unknown action still needs a credential, and a token caller is checked
 * against TOKEN_ACTIONS before anything runs.
 */
function handleRequest(e) {
  resetTabMemo();
  var params = (e && e.parameter) || {};
  var action = params.action;
  var result;
  try {
    var caller = resolveCaller(params);
    if (caller.refusal) return envelope(caller.refusal);
    if (caller.mode === 'token' && !isTokenAction(action, caller)) {
      return envelope(fail('This action is not permitted with an access token', 'not_permitted'));
    }
    // #713: a key caller's write is logged row by row, under the script lock.
    var data = isChangeLogged(caller, action, params.payload)
      ? withChangeLog(action, params, function () { return dispatch(action, params, caller); })
      : dispatch(action, params, caller);
    result = { success: true, data: data };
  } catch (err) {
    result = fail((err && err.message) || String(err), err && err.code, err && err.extra);
  }
  if (result && result.error) result.error = withoutToken(result.error, params.access_token);
  return envelope(result);
}

/** Run one action for an authenticated, authorized caller. Writes take the script lock. */
function dispatch(action, params, caller) {
  var write = function (fn) {
    var payload = parsePayload(params.payload);
    return withScriptLock(function () { return fn(payload); });
  };
  switch (action) {
    // Foods
    case 'getFoods': return getFoods(params);
    case 'getFood': return getFood(params.id);
    case 'upsertFood': return write(upsertFood);
    case 'deleteFood': return write(deleteFood);
    case 'setFoodWeight': return write(setFoodWeight);
    case 'lookupBarcode': return lookupBarcode(params);
    case 'getStarterFoods': return getStarterFoods(params);
    case 'addStarterFoods': return write(addStarterFoods);
    // Recipes
    case 'getRecipes': return getRecipes(params);
    case 'getRecipe': return getRecipe(params.id);
    case 'upsertRecipe': return write(upsertRecipe);
    case 'deleteRecipe': return write(deleteRecipe);
    case 'computeNutrition': return computeNutrition(parsePayload(params.payload));
    case 'importRecipe': return importRecipe(parseImportPayload(params.payload));
    // Walkthroughs
    case 'getWalkthrough': return getWalkthrough(params.recipe_id);
    case 'setWalkthrough': return write(setWalkthrough);
    case 'deleteWalkthrough': return write(deleteWalkthrough);
    // Plan
    case 'getPlan': return getPlan(params);
    case 'upsertPlanEntry': return write(upsertPlanEntry);
    case 'movePlanEntry': return write(movePlanEntry);
    case 'deletePlanEntry': return write(deletePlanEntry);
    case 'planWeek': return write(planWeek);
    // Trips
    case 'getTrips': return getTrips(params);
    case 'getTrip': return getTrip(params);
    case 'startTrip': return write(startTrip);
    case 'setTripItem': return write(setTripItem);
    case 'closeTrip': return write(closeTrip);
    case 'discardTrip': return write(discardTrip);
    case 'addToTrip': return write(addToTrip);
    case 'removeTripItem': return write(removeTripItem);
    // FoodLog
    case 'getFoodLog': return getFoodLog(params);
    case 'getFoodLogTotals': return getFoodLogTotals(params);
    case 'logFood': return write(function (p) { return logFood(p, caller); });
    case 'logEstimate': return write(function (p) { return logEstimate(p, caller); });
    case 'updateLogEntry': return write(function (p) { return updateLogEntry(p, caller); });
    case 'deleteLogEntry': return write(deleteLogEntry);
    // Groups, usuals logged, meal copy (#878)
    case 'logUsual': return write(function (p) { return logUsual(p, caller); });
    case 'logGroup': return write(function (p) { return logGroup(p, caller); });
    case 'logMeal': return write(function (p) { return logMeal(p, caller); });
    case 'copyMeal': return write(function (p) { return copyMeal(p, caller); });
    case 'setLogGroup': return write(setLogGroup);
    // Usuals (#877)
    case 'getUsuals': return getUsuals(params);
    case 'getUsual': return getUsual(params.id);
    case 'upsertUsual': return write(upsertUsual);
    case 'deleteUsual': return write(deleteUsual);
    // Combos found in the log (#879)
    case 'getCombos': return getCombos(params);
    case 'hideCombo': return write(hideCombo);
    case 'unhideCombos': return write(unhideCombos);
    // Cooks
    case 'getCooks': return getCooks(params);
    case 'upsertCook': return write(upsertCook);
    case 'deleteCook': return write(deleteCook);
    // Config and schema: key-only
    case 'getConfig': return getConfig();
    case 'setConfig': return write(setConfig);
    case 'ensureSchema': return ensureSchema();
    // MCP change log and undo (#713): key-only. undoCall takes its own lock and logs itself.
    case 'getChangeLog':
      return getChangeLog({ call_id: params.call_id, since: params.since, limit: params.limit });
    case 'undoCall': return undoCall(parsePayload(params.payload));
    default:
      throw new Error('Unknown action "' + cell(action) + '"');
  }
}
