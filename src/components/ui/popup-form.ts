"use client";

import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";

/**
 * Form behaviour shared by every pop-up that holds fields (Dialog, Sheet),
 * matching the Pace Management Portal so the two products behave alike:
 *
 *   - Opening puts the cursor in the first text field (`firstTextField`, used
 *     as the popup's `initialFocus`).
 *   - Enter in a single-line field presses the pop-up's main button; Ctrl+Enter
 *     (Cmd+Enter) does the same from a multi-line box (`onPopupKeyDown`).
 *   - Esc asks before closing if anything was typed (`useConfirmDiscard`).
 *
 * The main button is the last enabled `default` or `success` Button in the
 * footer, or failing that anywhere in the pop-up. A pop-up whose fields sit
 * in a <form> with its own submit button is left to the browser: Enter
 * already submits it, and pressing the button too would save twice.
 */

const TEXT_INPUT =
  /^(text|search|email|tel|url|password|number|date|time|month|week|datetime-local)$/;

/** The field the cursor should land in when a pop-up opens, if it has one. */
export function firstTextField(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const candidates = root.querySelectorAll<HTMLElement>(
    'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]):not([type=range]), textarea, [contenteditable="true"]'
  );
  for (const el of candidates) {
    const field = el as HTMLInputElement;
    if (field.disabled || field.readOnly || el.getAttribute("aria-hidden") === "true") continue;
    if (el.offsetParent === null) continue;
    return el;
  }
  return null;
}

function mainButton(root: HTMLElement): HTMLButtonElement | null {
  const selector =
    '[data-slot="button"]:is([data-variant="default"], [data-variant="success"]):not(:disabled):not([aria-disabled="true"])';
  const footer = root.querySelector('[data-slot$="-footer"]');
  const inFooter = footer ? [...footer.querySelectorAll<HTMLButtonElement>(selector)] : [];
  const pool = inFooter.length ? inFooter : [...root.querySelectorAll<HTMLButtonElement>(selector)];
  return pool.at(-1) ?? null;
}

/** Enter saves the pop-up. Attach as the popup's onKeyDown. */
export function onPopupKeyDown(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
  // A field's own handler (a tag input, a mention picker) already used it.
  if (e.defaultPrevented) return;
  const t = e.target as HTMLElement;
  const multiLine = t.tagName === "TEXTAREA" || t.isContentEditable;
  if (multiLine && !(e.ctrlKey || e.metaKey)) return;
  if (!multiLine) {
    if (t.tagName !== "INPUT" || !TEXT_INPUT.test((t as HTMLInputElement).type)) return;
    // An open autocomplete or combobox owns Enter.
    if (t.getAttribute("aria-expanded") === "true") return;
  }
  const form = (t as HTMLInputElement).form;
  if (form && !multiLine && form.querySelector('button[type="submit"], input[type="submit"]'))
    return;

  const btn = mainButton(e.currentTarget);
  if (!btn) return;
  e.preventDefault();
  btn.click();
}

/**
 * Esc closes the pop-up as usual, but if the person has typed into it, it
 * asks first. Typing is tracked from real input events, so fields a pop-up
 * fills in for itself (an edit form loading its record) do not count.
 */
export function useConfirmDiscard(popupRef: RefObject<HTMLElement | null>) {
  const dirty = useRef(false);

  useEffect(() => {
    const root = popupRef.current;
    if (!root) return;
    const onInput = (e: Event) => {
      if (e.isTrusted) dirty.current = true;
    };
    root.addEventListener("input", onInput, true);

    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !dirty.current) return;
      const active = document.activeElement;
      // A dropdown or a nested confirm inside the pop-up gets Esc first: focus
      // is in its own portal then, not in this pop-up.
      if (!active || !root.contains(active)) return;
      if (active.getAttribute("aria-expanded") === "true") return;
      if (window.confirm("Close without saving? What you typed will be lost.")) {
        dirty.current = false;
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Window capture runs before the dialog's own Esc handling.
    window.addEventListener("keydown", onKey, true);
    return () => {
      root.removeEventListener("input", onInput, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [popupRef]);
}

/**
 * Renders nothing; mounts `useConfirmDiscard` with the pop-up itself, so the
 * guard starts clean each time the pop-up opens. Place it inside the Popup.
 */
export function ConfirmDiscard({ popupRef }: { popupRef: RefObject<HTMLElement | null> }) {
  useConfirmDiscard(popupRef);
  return null;
}
