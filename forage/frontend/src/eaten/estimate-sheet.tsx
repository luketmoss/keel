import { useRef, useState } from 'preact/hooks';
import type { ForageApi } from '../api/client';
import { EXTRA_KEYS, SLOTS, type ExtraKey, type FoodLogEntry, type Slot } from '../api/types';
import { ConfirmSheet, Sheet } from '../ui/sheet';
import {
  COUNTER_FROM,
  EXTRA_FIELDS,
  MACROS,
  MACRO_LABELS,
  MACRO_UNITS,
  MAX_DESCRIPTION,
  MAX_NAME,
  changesOf,
  checkLine,
  draftOf,
  emptyDraft,
  estimateRefusal,
  hasExtras,
  inputOf,
  isDirty,
  isValid,
  problems,
  type Draft,
  type MacroKey,
} from './estimate';
import { dayPossessive, newLogId } from './format';
import type { SavedLog } from './amount-sheet';

interface Props {
  api: ForageApi;
  /** The meal the sheet was opened for, which a new estimate starts on. An edit starts on its own. */
  slot: Slot;
  /** The day the sheet was opened for: a new estimate is saved to it even past midnight. */
  date: string;
  today: string;
  /** Editing this estimate, in place of logging one. */
  entry?: FoodLogEntry;
  /**
   * Saved: the status text (`Logged X`, `Saved X`, `Deleted X`) and what the write answered, as the amount sheet
   * reports it (#785); the screen patches its day, then closes the sheet.
   */
  onSaved: (status: string, saved: SavedLog) => void;
  onClose: () => void;
}

/** `Thanksgiving dinner`, as the sheet's placeholder. */
const NAME_PLACEHOLDER = 'Thanksgiving dinner';

const MACRO_CLASS: Partial<Record<MacroKey, string>> = {
  protein_g: 'tray-macro-protein',
  carbs_g: 'tray-macro-carbs',
  fat_g: 'tray-macro-fat',
};

/**
 * The Estimate sheet (#953): a meal logged by its totals, for adding and editing. A name, what was in it, the whole
 * meal's calories and macros, the seven optional nutrients, and the meal. Nothing goes into the library.
 */
export function EstimateSheet({ api, slot: openedFor, date, today, entry, onSaved, onClose }: Props) {
  const start = useRef<Draft>(entry ? draftOf(entry) : emptyDraft());
  const [draft, setDraft] = useState<Draft>(start.current);
  const [slot, setSlot] = useState<Slot>(entry?.slot ?? openedFor);
  const [more, setMore] = useState(entry ? hasExtras(start.current) : false);
  // A field's problem shows once it has lost focus (or a save was tried).
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; gone: boolean } | null>(null);
  const [confirming, setConfirming] = useState<'delete' | 'discard' | null>(null);
  // One id per sheet open: a second tap or a retry after a lost answer leaves one entry (logEstimate upserts by id).
  const id = useRef(entry?.id ?? newLogId());
  const busy = useRef(false);

  const p = problems(draft);
  const valid = isValid(p);
  // What closing would lose: anything typed in a new estimate, any change to an edited one.
  const typed = isDirty(draft, start.current) || (!!entry && slot !== entry.slot);
  const check = checkLine(draft);
  const extraProblem = EXTRA_KEYS.some((k) => p.extras[k]);
  const showMore = more || extraProblem;
  const touch = (k: string) => setTouched((t) => (t[k] ? t : { ...t, [k]: true }));
  const shown = (k: string) => !!touched[k];

  function set(change: (d: Draft) => Draft) {
    setDraft(change);
    setError((e) => (e?.gone ? e : null));
  }

  function requestClose() {
    if (saving) return;
    if (typed) setConfirming('discard');
    else onClose();
  }

  async function save() {
    if (!valid || saving || busy.current) return;
    if (error?.gone) return onClose();
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      if (entry) {
        const changes = changesOf(draft, entry, slot);
        if (!Object.keys(changes).length) return onClose();
        const stored = await api.updateLogEntry(entry.id, changes);
        onSaved(`Saved ${stored.name ?? draft.name.trim()}`, { entry: stored });
      } else {
        const stored = await api.logEstimate(inputOf(draft, id.current, date, slot));
        onSaved(`Logged ${stored.name ?? draft.name.trim()}`, { entry: stored });
      }
    } catch (err) {
      setError(estimateRefusal(err));
      busy.current = false;
      setSaving(false);
    }
  }

  async function remove() {
    if (!entry || busy.current) return;
    busy.current = true;
    try {
      await api.deleteLogEntry(entry.id);
      onSaved(`Deleted ${entry.name}`, { removed: entry.id });
    } catch {
      busy.current = false;
      setConfirming(null);
      setError({ text: "Couldn't delete. Try again.", gone: false });
    }
  }

  if (confirming === 'delete' && entry) {
    return (
      <ConfirmSheet
        title={`Delete ${entry.name} from ${entry.slot}?`}
        message={`Its calories come off ${dayPossessive(entry.date, today)} total.`}
        confirm="Delete"
        cancel="Cancel"
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(null)}
      />
    );
  }

  const left = MAX_DESCRIPTION - draft.description.length;
  const title = entry ? 'Edit estimate' : `Estimate for ${openedFor.toLowerCase()}`;

  const footer = (
    <>
      {error && (
        <p class="danger-text amount-error" role="status" data-testid="estimate-error">
          {error.text}
        </p>
      )}
      <button
        type="button"
        class="btn btn-primary btn-block"
        onClick={() => void save()}
        disabled={error?.gone ? false : !valid || saving}
        aria-busy={saving}
        data-testid="estimate-save"
      >
        {error?.gone ? 'Close' : entry ? 'Save' : 'Log it'}
      </button>
      {entry && !error?.gone && (
        <button
          type="button"
          class="text-btn danger-text delete-entry"
          onClick={() => setConfirming('delete')}
          disabled={saving}
          data-testid="delete-entry"
        >
          Delete entry
        </button>
      )}
    </>
  );

  return (
    <>
      <Sheet title={title} onClose={requestClose} testId="estimate-sheet" focusPanel={!!entry} footer={footer} tall>
        <label class="field-label" for="est-name">
          Name
        </label>
        <input
          id="est-name"
          class="field"
          autoComplete="off"
          maxLength={MAX_NAME}
          placeholder={NAME_PLACEHOLDER}
          value={draft.name}
          disabled={saving}
          data-autofocus={entry ? undefined : true}
          aria-invalid={shown('name') && p.name ? true : undefined}
          aria-describedby={shown('name') && p.name ? 'est-name-error' : undefined}
          onInput={(e) => {
            const value = e.currentTarget.value;
            set((d) => ({ ...d, name: value }));
          }}
          onBlur={() => touch('name')}
          data-testid="est-name"
        />
        {shown('name') && p.name && (
          <p class="field-error" id="est-name-error">
            {p.name}
          </p>
        )}

        <label class="field-label" for="est-description">
          What was in it <span class="hint-inline">Optional</span>
        </label>
        <textarea
          id="est-description"
          class="field est-description"
          rows={3}
          maxLength={MAX_DESCRIPTION}
          placeholder="Turkey, stuffing, mashed potatoes, pie…"
          value={draft.description}
          disabled={saving}
          onInput={(e) => {
            const el = e.currentTarget;
            // Grows to 8 rows, then scrolls.
            el.style.height = 'auto';
            el.style.height = `${Math.min(el.scrollHeight, 8 * 24 + 16)}px`;
            const value = el.value;
            set((d) => ({ ...d, description: value }));
          }}
          data-testid="est-description"
        />
        {left <= COUNTER_FROM && (
          <p class="hint est-counter" data-testid="est-counter">
            {draft.description.length.toLocaleString('en-US')} / {MAX_DESCRIPTION.toLocaleString('en-US')}
          </p>
        )}

        <p class="card-label est-whole" id="est-whole">
          For the whole meal
        </p>
        <div class="est-grid" role="group" aria-labelledby="est-whole">
          {MACROS.map((k) => {
            const err = shown(k) ? p.macros[k] : undefined;
            return (
              <div key={k} class="est-cell">
                <label class={`field-label ${MACRO_CLASS[k] ?? ''}`} for={`est-${k}`}>
                  {MACRO_LABELS[k]}
                  <span class="visually-hidden">, {MACRO_UNITS[k]}</span>
                </label>
                <div class="est-input">
                  <input
                    id={`est-${k}`}
                    class="field"
                    inputMode="decimal"
                    value={draft.macros[k]}
                    disabled={saving}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `est-${k}-error` : undefined}
                    onInput={(e) => {
                      const value = e.currentTarget.value;
                      set((d) => ({ ...d, macros: { ...d.macros, [k]: value } }));
                    }}
                    onBlur={() => touch(k)}
                    data-testid={`est-${k}`}
                  />
                  <span class="est-unit" aria-hidden="true">
                    {MACRO_UNITS[k]}
                  </span>
                </div>
                {err && (
                  <p class="field-error" id={`est-${k}-error`}>
                    {err}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <p class="hint est-check" role="status" data-testid="est-check">
          {check ?? ''}
        </p>

        <button
          type="button"
          class="est-more"
          aria-expanded={showMore}
          aria-controls="est-more-body"
          onClick={() => setMore(!showMore)}
          data-testid="est-more"
        >
          <span>More nutrients</span>
          <span aria-hidden="true">{showMore ? '⌃' : '⌄'}</span>
        </button>
        {showMore && (
          <div id="est-more-body" class="nf-list est-extras" data-testid="est-extras">
            <p class="hint">Leave any blank you don't know.</p>
            {EXTRA_FIELDS.map(({ key, label, unit }) => {
              const err = p.extras[key];
              return (
                <div key={key} class="nf-row">
                  <label class="nf-label" for={`est-${key}`}>
                    {label} {unit}
                  </label>
                  <input
                    id={`est-${key}`}
                    class="field nf-input"
                    inputMode="decimal"
                    value={draft.extras[key]}
                    disabled={saving}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `est-${key}-error` : undefined}
                    onInput={(e) => {
                      const value = e.currentTarget.value;
                      set((d) => ({ ...d, extras: { ...d.extras, [key as ExtraKey]: value } }));
                    }}
                    data-testid={`est-${key}`}
                  />
                  {err && (
                    <span class="field-error nf-error" id={`est-${key}-error`}>
                      {err}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <p class="field-label" id="est-meal">
          Meal
        </p>
        <div class="chip-row" role="group" aria-labelledby="est-meal">
          {SLOTS.map((s) => (
            <button
              key={s}
              type="button"
              class="chip"
              aria-pressed={slot === s}
              onClick={() => setSlot(s)}
              disabled={saving}
            >
              {s}
            </button>
          ))}
        </div>
      </Sheet>
      {confirming === 'discard' && (
        <Sheet
          title={entry ? 'Discard your changes?' : 'Discard this estimate?'}
          onClose={() => setConfirming(null)}
          closable={false}
          alert
          testId="discard-prompt"
        >
          <p class="sheet-message">What you typed won't be saved.</p>
          <div class="sheet-actions">
            <button type="button" class="btn btn-secondary" onClick={onClose} data-testid="discard-estimate">
              Discard
            </button>
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => setConfirming(null)}
              data-autofocus
              data-testid="keep-editing"
            >
              Keep editing
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
