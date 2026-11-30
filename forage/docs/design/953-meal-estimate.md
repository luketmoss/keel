# 953 — Log a one-off estimated meal

Specifies [#953](https://github.com/luketmoss/keel/issues/953). Builds on:

- the Eaten day, entry rows, the Amount sheet, its delete confirmation and the MCP tool wording in [`712-food-log.md`](712-food-log.md)
- the Add sheet and tray in [`933-add-tray.md`](933-add-tray.md)
- the "busy, then patch, close and toast together, then a quiet refresh" rule in [`785-instant-saves.md`](785-instant-saves.md)
- the seven extra nutrients' labels, order, flat layout and validation messages in [`756-label-nutrition.md`](756-label-nutrition.md) and [`776-flat-label-fields.md`](776-flat-label-fields.md)
- Save as a recipe's select mode in [`788-save-as-recipe.md`](788-save-as-recipe.md)
- Copy a meal in [`884-copy-a-meal.md`](884-copy-a-meal.md)

None of those is restated. Tokens come from [`suite-language.md`](../../../ui/docs/design/suite-language.md). There are no standing documents in `forage/docs/design/`. Nothing here introduces a token.

## The idea

An **estimate** is one entry for a meal whose ingredients nobody knows: a name, optionally what was in it, and the whole meal's calories and macros, typed in. It goes into a meal and the day's totals like any entry. It doesn't go into the library, so it never comes back in search or Recent.

The numbers usually come from a conversation with an agent ("turkey, stuffing, two scoops of mashed potatoes…"), which logs it through `forage_log_estimate`. The app's job is to show it honestly, let it be fixed, and let one be typed in by hand when there's no agent to hand.

## Main path (app)

1. On Thursday, tap **Add to dinner**. The Add sheet opens as #933 describes. At its foot, under **Not here? Add a food**, is a second full-width secondary button: **Estimate a meal**.
2. Tap it. The **Estimate** sheet opens over the Add sheet, titled `Estimate for dinner`, with **Name** focused.
3. Type `Thanksgiving dinner`, then in **What was in it** type `Turkey breast, stuffing, cranberry sauce, sweet potatoes, mashed potatoes, a roll, pumpkin pie`.
4. Type 1850 in **Calories**, then 95 in **Protein**, 190 in **Carbs** and 78 in **Fat**. Under the fields, the check line reads `The macros add up to about 1,842 kcal.`
5. Tap **Log it**. The button shows busy. When `logEstimate` answers, all of these happen in one update:
   - the Estimate sheet closes
   - the Add sheet closes too, because its tray is empty
   - Dinner lists `Thanksgiving dinner` with line two `Estimate` and `1,850 kcal` at the right
   - the toast reads `Logged Thanksgiving dinner to dinner` with **Undo**

   The day card then refreshes quietly (#785).
6. Later, tap the row. The Estimate sheet opens titled `Edit estimate`, filled with what was stored. Change Carbs to 175 and tap **Save**. The row and totals update, and the toast reads `Saved Thanksgiving dinner`.

## Where it starts

- **The Add sheet's foot.** **Estimate a meal** sits under **Not here? Add a food** in every Add sheet state that shows that button, including `Nothing matches "…"` and `No foods in your library yet.` It is secondary, full width and 44px or more, like the button above it. The meal is the one the Add sheet was opened for.
- **Not in search results or Recent.** An estimate is never listed in the Add sheet, so it can't be tapped into the tray. Recent skips entries with no food or recipe, and it still shows up to 10 foods and recipes.
- **Not in the tray.** An estimate is logged by its own sheet with its own write (`logEstimate`), never through `logMeal`.
  - Tapping **Estimate a meal** with items in the tray leaves the tray alone.
  - After **Log it**, the Estimate sheet closes back to the Add sheet. The tray is unchanged and the status line reads `Logged Thanksgiving dinner`.
  - Only an empty tray closes the Add sheet as well (step 5). This keeps the tray's one-write rule intact.

## The Estimate sheet

A bottom sheet like the Amount sheet: the same header, padding, footer and focus trap. Top to bottom:

1. **Name.** Label `Name`, a text field, placeholder `Thanksgiving dinner`, `autocomplete="off"`, at most 120 characters (`maxlength`). It is focused when a new estimate opens.
2. **What was in it.** Label `What was in it`, then `Optional` in `--text-sm` `--color-text-secondary`.
   - A `textarea`, 3 rows tall, growing up to 8 rows and then scrolling, at most 2,000 characters.
   - Placeholder `Turkey, stuffing, mashed potatoes, pie…`.
   - Within 200 characters of the limit, a counter under it in `--text-xs` `--color-text-secondary`: `1,840 / 2,000`.
3. **For the whole meal.** A `card-label` heading `For the whole meal`, then four fields in a two-by-two grid at every width:
   - **Calories** (unit `kcal`) and **Protein** (`g`) on the first row
   - **Carbs** (`g`) and **Fat** (`g`) on the second
   - each `inputmode="decimal"`, with its unit as a suffix inside the field
   - labels in the macro colours' text tokens, as the amount sheet's macro row uses them
4. **The check line**, `--text-sm` `--color-text-secondary`, `role="status"`, shown once all four fields hold a number.
   - It reads `The macros add up to about 1,842 kcal.` That figure is 4 × protein + 4 × carbs + 9 × fat, rounded to the nearest 10.
   - When it differs from Calories by more than 15% (of Calories), the line adds ` Worth a second look.` It stays in `--color-text-secondary`: the words carry it, and the suite has no warning text colour.
   - It never blocks saving: an estimate is a guess, and alcohol or fiber can account for the gap.
5. **More nutrients**, a disclosure row 44px or more with a chevron, `aria-expanded`.
   - Collapsed when a new estimate opens. Expanded when editing an estimate that has any of the seven.
   - Open, it shows the hint `Leave any blank you don't know.`, then the seven fields flat and in label order exactly as #776 lays them out (Saturated fat g … Added sugars g). There is no `Per serving` hint: they are for the whole meal.
6. **Meal.** #712's chips for the five slots (Breakfast, Lunch, Dinner, After dinner, Snacks), `aria-pressed`. A new estimate starts on the meal it was opened from, an edited one on its own meal.
7. **Primary button.** **Log it** for a new estimate, **Save** when editing, full width, pinned in the footer. When editing, a danger text button **Delete entry** sits under it.

The date is never shown or editable: it is the day the Add sheet or row was opened from, as with #712.

## The entry row

An estimate on the day is #712's entry row with these differences:

- **Line one:** its name.
- **Line two:** the word `Estimate` in `--color-text-secondary`, as text rather than #882's amount chip, since there is no amount to edit inline. It never reads `No nutrition`, `A removed food` or `A removed recipe`.
- **Right:** its kcal, as any entry.
- **Tapping anywhere on the row** opens the Estimate sheet in edit mode.
- **Accessible name:** `Thanksgiving dinner, estimate, 1,850 kcal. Edit`.

The description is not on the row. It is in the sheet, and in `forage_food_log` for an agent.

Elsewhere on the day:

- **Copy a meal (#884)** copies an estimate like any entry, as a new estimate with the same name, description and numbers. Its rows in the copy picker read as above.
- **Save as a recipe (#788):** in select mode an estimate row is shown like a recipe entry, `aria-disabled="true"` with a dashed check box and its text at half opacity. It can't be ticked.
- **Groups (#885):** an estimate is never inside a group, so it always sits as a loose row in the meal.
- **The day card and meal totals** include it with no marker. #712's `Low` chip is unchanged: an estimate has numbers, so it never makes a day low.

## Validation

Save is disabled until the form is valid. Each problem shows under its field in `--color-danger-text` once that field has lost focus or Save was attempted:

| Case | Message |
|---|---|
| Name blank (spaces count as blank) | `Give it a name.` |
| Any of the four blank | `Enter the calories.` / `Enter the protein.` / `Enter the carbs.` / `Enter the fat.` |
| A number below 0, or not a number | `Enter a number, 0 or more.` |
| A number over 99999 | `That's more than 99,999.` |
| The seven's cross-checks | 756's messages, unchanged (e.g. `Fiber can't be more than carbs.`), checked against the four above |

0 is allowed: a black coffee estimate of 0 kcal is legitimate. The API applies the same rules and its refusal text, when it gets that far, is shown as below.

## States

| State | Shows |
|---|---|
| New, empty | Fields empty, no check line, **Log it** disabled |
| Invalid | Messages as above, **Log it** / **Save** disabled |
| Saving | Button busy (`aria-busy`), fields disabled |
| Save failed | `role="status"` above the button in `--color-danger-text`: `Couldn't save: <the API's fixed text>`, or `Couldn't save. Your estimate is kept here. Try again.` The sheet stays open with everything typed |
| Edit, unchanged | **Save** enabled. Saving with no change closes the sheet with no write and no toast |
| Entry deleted elsewhere meanwhile | Save fails with the API's `Log entry "lg_…" not found`, fixed to `This entry was deleted.`, and the button becomes **Close** |

**Undo** (the toast after **Log it**) deletes exactly that entry. The toast then reads `Removed Thanksgiving dinner from dinner`.

**Delete** uses #712's confirmation with the estimate's name: `Delete Thanksgiving dinner from Dinner? Its calories come off today's total.` On delete the sheet closes and the status line says `Deleted Thanksgiving dinner`.

## Closing with something typed

Close, Escape and the backdrop with unsaved input open the suite's confirm dialog (`role="alertdialog"`), as #706's import does. Unsaved input means a new estimate with anything typed, or an edit with any change.

- Title `Discard this estimate?` (when editing: `Discard your changes?`)
- Message `What you typed won't be saved.`
- Buttons **Discard** and **Keep editing** (primary, focused)

A description takes real effort to type, so losing it to a stray backdrop tap is worth one extra tap. With nothing typed or changed, the sheet closes as usual.

## Edge cases

- **Rapid taps on Log it.** The sheet's entry `id` is fixed when it opens, so a second tap or a retry after a lost answer leaves one entry (`logEstimate` upserts by `id`).
- **The day changes while the sheet is open (midnight).** The estimate goes to the day it was opened for, as #712.
- **A name typed with leading or trailing spaces.** Trimmed on save. A name that is only spaces is blank.
- **Two estimates with the same name in one meal.** Allowed. Each is its own row.
- **Long name.** It wraps on line one, as food names do at 375px (#712): nothing truncated, no horizontal scroll.
- **Decimal input.** The fields take `.` decimals, stored to 0.1 and shown as whole kcal and grams on the row, as other entries are.
- **Offline.** Save fails as above, and **Try again** is the same button.
- **Demo mode.** It works the same against the demo API. The demo day includes no estimate by default.

## Agent path (MCP)

Same wording rules as #712: the write tools end with #713's reminder, and refused calls have no reminder.

| Tool | Inputs | Calls | Result |
|---|---|---|---|
| `forage_log_estimate` (write) | `name`, `description` (optional), `kcal`, `protein_g`, `carbs_g`, `fat_g`, any of the seven (optional), `slot`, `date` (default today), `dry_run` (default true) | `logEstimate` | Preview, or the stored entry and its `id` |
| `forage_update_log` (write) | adds `name`, `description` and the nutrition fields, for an estimate only | `updateLogEntry` | `Before: … / After: …` |
| `forage_food_log` (read) | unchanged | unchanged | An estimate's line, below |

**`forage_log_estimate`'s description** says:

- it logs one meal whose ingredients aren't known, as a name plus the whole meal's totals, without adding anything to the library
- to work the numbers out with the user first, and to show the user the preview before logging
- to log only what the user said they ate
- to check `forage_food_log` before retrying a write whose answer was lost

**Dry run** (default, no reminder):
```
Preview — nothing logged.
Dinner · Thu 2026-11-26
Thanksgiving dinner (estimate) · 1,850 kcal · Protein 95 g · Carbs 190 g · Fat 78 g
Turkey breast, stuffing, cranberry sauce, sweet potatoes, mashed potatoes, a roll, pumpkin pie

Call again with dry_run: false to log it.
```
When the macros' 4/4/9 figure differs from kcal by more than 15%, a last line before the call-again line reads `Note: the macros add up to about 1,420 kcal, not 1,850.` The same check as the sheet, never a refusal.

**Saved** (reminder follows):
```
Logged Thanksgiving dinner (estimate) to Dinner on Thu 2026-11-26: 1,850 kcal (id lg_1a2b3c4d).
Undo with forage_undo, call 7c1e…
```

**In `forage_food_log`**, an estimate is one line. Its description follows on the next line, indented four spaces and cut at 200 characters with `…`:
```
Dinner
  lg_1a2b3c4d  Thanksgiving dinner · estimate · 1,850 kcal
      Turkey breast, stuffing, cranberry sauce, sweet potatoes, mashed potatoes, a roll, pumpkin pie
```

**Refused:** `Nothing logged. <the API's fixed text>`, for example `Nothing logged. name is required.`

## Copy

- **Add sheet button:** `Estimate a meal`
- **Sheet titles:** `Estimate for dinner` (the meal as #826 names it), `Edit estimate`
- **Field labels:** `Name`, `What was in it`, `Optional`, `For the whole meal`, `Calories`, `Protein`, `Carbs`, `Fat`, `More nutrients`, `Leave any blank you don't know.`
- **Placeholders:** `Thanksgiving dinner`, `Turkey, stuffing, mashed potatoes, pie…`
- **Check line:** `The macros add up to about 1,842 kcal.`, plus ` Worth a second look.` when it's off
- **Buttons:** `Log it`, `Save`, `Delete entry`, `Close`
- **Row:** line two `Estimate`. Accessible name `Thanksgiving dinner, estimate, 1,850 kcal. Edit`
- **Toasts and status:**
  - `Logged Thanksgiving dinner to dinner` with `Undo`
  - `Removed Thanksgiving dinner from dinner`
  - `Saved Thanksgiving dinner`
  - `Logged Thanksgiving dinner` (status line, with items in the tray)
  - `Deleted Thanksgiving dinner`
- **Validation:** `Give it a name.`, `Enter the calories.`, `Enter the protein.`, `Enter the carbs.`, `Enter the fat.`, `Enter a number, 0 or more.`, `That's more than 99,999.`
- **Failures:** `Couldn't save. Your estimate is kept here. Try again.`, `This entry was deleted.`
- **Close prompt:** `Discard this estimate?`, `Discard your changes?`, `What you typed won't be saved.`, `Discard`, `Keep editing`

## Accessibility

- Each field has a visible `<label>`. Each unit suffix is part of its field's accessible name (`Calories, kcal`).
- Validation messages are tied to their fields with `aria-describedby`, and `aria-invalid` is set while shown.
- The check line is a polite `role="status"`, announced at most once per change of the four.
- **More nutrients** is a button with `aria-expanded` that controls the section.
- The sheet traps focus and closes on Escape (or prompts, above).
  - New: focus starts on **Name**. Editing: focus starts on the sheet's heading.
  - After Log it, focus returns to the **Add to dinner** row, or to the Add sheet's search field when the tray kept it open.
  - After Save or Delete, focus returns to the row, or to the meal's Add row once the row is gone.
- `Estimate` on the row is text, not colour or an icon alone.
- Every control is 44px or more.

## Measured

No criterion here asserts a new quantity. The floors already in #712 and #933 are checked by `/test` with `getBoundingClientRect()` per `stack-web`:

- entry rows 56px or more
- the two Add sheet foot buttons, the meal chips, the More nutrients row and Delete entry 44px or more
- at 375px the four macro fields hold their two-by-two grid with no horizontal scroll

## New tokens

None.
