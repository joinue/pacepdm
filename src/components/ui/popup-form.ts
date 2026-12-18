"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";

/**
 * Form behaviour shared by every pop-up that holds fields (Dialog, Sheet),
 * matching the Pace Management Portal so the two products behave alike:
 *
 *   - Opening puts the cursor in the first text field (`popupInitialFocus`,
 *     used as the popup's `initialFocus`), except on a touch screen, where
 *     that would raise the keyboard over the form before anyone has read it.
 *   - Enter in a single-line field presses the pop-up's main button; Ctrl+Enter
 *     (Cmd+Enter) does the same from a multi-line box (`onPopupKeyDown`).
 *   - Esc asks before closing if anything was typed (`useConfirmDiscard`).
 *
 * The main button is the last enabled `default` or `success` Button in the
 * footer, or failing that anywhere in the pop-up. A pop-up whose fields sit
 * in a <form> with its own submit button is left to the browser: Enter
 * already submits it, and pressing the button too would save twice.
 *
 * On a touch screen the pop-up also keeps clear of the on-screen keyboard
 * (`useTouchKeyboard`).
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

/** A phone or tablet: the main pointer is a finger, and typing raises a keyboard. */
function touchFirst(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

function isTextField(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) return true;
  return el instanceof HTMLInputElement && TEXT_INPUT.test(el.type);
}

/**
 * What a pop-up focuses when it opens: its first text field. On a touch
 * screen it is the pop-up itself, so the keyboard stays down until the person
 * taps the field they want.
 */
export function popupInitialFocus(root: HTMLElement | null): HTMLElement | true {
  if (root && touchFirst()) return root;
  return firstTextField(root) ?? true;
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

const DISCARD_QUESTION = "Close without saving? What you typed will be lost.";

/** Set on a pop-up once the person has typed into it. */
const UNSAVED_ATTRIBUTE = "data-unsaved";

/**
 * The open pop-up's element, for its root. Swiping a sheet or dialog closed
 * reaches the root's onOpenChange, which sits above the pop-up and needs it to
 * ask the question below.
 */
export const PopupElementContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

/**
 * A swipe asks before throwing typed input away, as Esc does: a swipe is far
 * easier to make by accident. Answered no, the close is cancelled and the
 * pop-up springs back. Call it first in the root's onOpenChange, and pass the
 * change on only if `details.isCanceled` is still false.
 */
export function guardSwipeClose(
  popup: HTMLElement | null,
  open: boolean,
  details: { reason: string; cancel: () => void }
) {
  if (open || details.reason !== "swipe" || !popup?.hasAttribute(UNSAVED_ATTRIBUTE)) return;
  if (window.confirm(DISCARD_QUESTION)) {
    popup.removeAttribute(UNSAVED_ATTRIBUTE);
    return;
  }
  details.cancel();
}

/**
 * Touch and pointer events from a dialog, menu or viewer opened inside a
 * swipeable pop-up reach it through React's tree, though they are portalled
 * elsewhere in the page. Left alone, a drag across the dialog in front would
 * drag the pop-up behind it. Spread the handlers on the Popup: they stop those
 * events below the drawer's own handlers, which sit on its Viewport.
 */
export function useForeignGestureStop(popupRef: RefObject<HTMLElement | null>) {
  const stop = useCallback(
    (e: SyntheticEvent) => {
      const popup = popupRef.current;
      if (popup && e.target instanceof Node && !popup.contains(e.target)) e.stopPropagation();
    },
    [popupRef]
  );
  return { onPointerDown: stop, onTouchStart: stop, onTouchMove: stop, onTouchEnd: stop };
}

/**
 * Esc closes the pop-up as usual, but if the person has typed into it, it
 * asks first. (A swipe asks too: see guardSwipeClose.) Typing is tracked from real input events, so fields a pop-up
 * fills in for itself (an edit form loading its record) do not count.
 */
export function useConfirmDiscard(popupRef: RefObject<HTMLElement | null>) {
  const dirty = useRef(false);

  useEffect(() => {
    const root = popupRef.current;
    if (!root) return;
    const onInput = (e: Event) => {
      if (!e.isTrusted) return;
      dirty.current = true;
      // Read by guardSwipeClose, which runs in the pop-up's root, not here.
      root.setAttribute(UNSAVED_ATTRIBUTE, "");
    };
    root.addEventListener("input", onInput, true);

    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !dirty.current) return;
      const active = document.activeElement;
      // A dropdown or a nested confirm inside the pop-up gets Esc first: focus
      // is in its own portal then, not in this pop-up.
      if (!active || !root.contains(active)) return;
      if (active.getAttribute("aria-expanded") === "true") return;
      if (window.confirm(DISCARD_QUESTION)) {
        dirty.current = false;
        root.removeAttribute(UNSAVED_ATTRIBUTE);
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

/** Below this, a shorter visual viewport is a browser toolbar, not a keyboard. */
const KEYBOARD_MIN_HEIGHT = 80;

/**
 * Keeps a pop-up usable beside an on-screen keyboard. Does nothing where the
 * main pointer is a mouse.
 *
 *   - A field marked `autoFocus` takes focus as the pop-up mounts, whatever
 *     `initialFocus` says. Focus goes back to the pop-up.
 *   - A browser does not lay the page out again for its keyboard: it draws the
 *     keyboard over the bottom of it. While it is up the pop-up carries
 *     `--keyboard-inset` (how much of the bottom is covered) and
 *     `--visible-height` (what is left), and its classes use them to stay in
 *     the part of the screen that can be seen.
 */
export function useTouchKeyboard(popupRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = popupRef.current;
    if (!root || !touchFirst()) return;

    const focused = document.activeElement;
    if (focused !== root && root.contains(focused) && isTextField(focused)) {
      root.focus({ preventScroll: true });
    }

    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      // A pinch-zoom shrinks the visual viewport too; that is not a keyboard.
      if (covered < KEYBOARD_MIN_HEIGHT || viewport.scale > 1.05) {
        root.style.removeProperty("--keyboard-inset");
        root.style.removeProperty("--visible-height");
        return;
      }
      root.style.setProperty("--keyboard-inset", `${Math.round(covered)}px`);
      root.style.setProperty("--visible-height", `${Math.round(viewport.height)}px`);
      // The pop-up has just become shorter: keep the field being typed in on show.
      const field = document.activeElement;
      if (root.contains(field) && isTextField(field)) {
        requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
      }
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [popupRef]);
}

/**
 * Renders nothing; mounts the pop-up's behaviour with the pop-up itself, so
 * the discard guard starts clean each time it opens. Place it inside the Popup.
 */
export function PopupBehaviour({ popupRef }: { popupRef: RefObject<HTMLElement | null> }) {
  useConfirmDiscard(popupRef);
  useTouchKeyboard(popupRef);
  return null;
}
