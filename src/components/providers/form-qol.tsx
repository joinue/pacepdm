"use client";

import { useEffect } from "react";

/**
 * Form quality of life, delegated from the document so every form picks it up
 * with no change at its call site (matches the Pace Management Portal):
 *
 *   - Pressing Enter never reloads the page through a native form submit.
 *   - The mouse wheel never changes a number field, and clicking a number
 *     field selects its contents.
 *   - Start/end pairs: changing a start time moves the end time and keeps the
 *     length, stopping at 11:59pm; an end date cannot be set before its start.
 *
 * Pairs are found by id or name: `…start` pairs with `…end`, `…from` with
 * `…to` (`reporting-workday-start` / `reporting-workday-end`).
 *
 * Pop-up behaviour (focus the first field, Enter saves, Esc asks before
 * discarding) lives with the pop-ups, in components/ui/popup-form.ts.
 */
export function FormQoL() {
  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      // React's onSubmit has already run by the time this document listener
      // sees the event. A form with no action of its own has nowhere to go:
      // submitting natively would only reload the page and lose the entry.
      const form = e.target as HTMLFormElement;
      if (!e.defaultPrevented && !form.hasAttribute("action")) e.preventDefault();
    };

    const onWheel = (e: WheelEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === "number" && e.target === el) el.blur();
    };

    const onFocusIn = (e: FocusEvent) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.type === "number") {
        // On the next tick, so the mouseup that follows a click keeps it.
        setTimeout(() => {
          if (document.activeElement === el) el.select();
        }, 0);
      }
      if (el.type === "time") el.dataset.prev = el.value;
    };

    const onChange = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !el.value) return;

      if (el.type === "time") {
        const end = partner(el);
        if (!end) return;
        const start = toMinutes(el.value);
        const prevStart = toMinutes(el.dataset.prev);
        const prevEnd = toMinutes(end.value);
        el.dataset.prev = el.value;
        if (start === null) return;
        // Keep whatever length it already had; half an hour if there was none.
        const length =
          prevStart !== null && prevEnd !== null && prevEnd > prevStart ? prevEnd - prevStart : 30;
        setValue(end, fromMinutes(start + length));
        return;
      }

      if (el.type === "date") {
        const end = partner(el);
        if (!end) return;
        end.min = el.value;
        if (end.value && end.value < el.value) setValue(end, el.value);
      }
    };

    document.addEventListener("submit", onSubmit);
    document.addEventListener("wheel", onWheel, { passive: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("change", onChange);
    return () => {
      document.removeEventListener("submit", onSubmit);
      document.removeEventListener("wheel", onWheel);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("change", onChange);
    };
  }, []);

  return null;
}

const PAIRS: [RegExp, string][] = [
  [/start$/i, "end"],
  [/from$/i, "to"],
];

/** The end field that belongs to a start field, if the page has one. */
function partner(el: HTMLInputElement): HTMLInputElement | null {
  for (const key of [el.id, el.name]) {
    if (!key) continue;
    for (const [pattern, to] of PAIRS) {
      if (!pattern.test(key)) continue;
      const want = key.replace(pattern, (m) => (m[0] === m[0].toUpperCase() ? cap(to) : to));
      const scope = el.form ?? document;
      const found =
        scope.querySelector<HTMLInputElement>(`[name="${CSS.escape(want)}"]`) ??
        document.getElementById(want);
      if (found instanceof HTMLInputElement && found.type === el.type) return found;
    }
  }
  return null;
}

function cap(s: string) {
  return s[0].toUpperCase() + s.slice(1);
}

function toMinutes(v: string | undefined): number | null {
  const [h, m] = (v ?? "").split(":").map(Number);
  return Number.isNaN(h) || v === "" || v === undefined ? null : h * 60 + (m || 0);
}

function fromMinutes(n: number): string {
  const capped = Math.min(n, 23 * 60 + 59);
  const h = String(Math.floor(capped / 60)).padStart(2, "0");
  const m = String(capped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

/**
 * Set a field's value the way typing would, so a React-controlled field's
 * onChange runs and its state follows. Assigning .value alone would be undone
 * on React's next render.
 */
function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
