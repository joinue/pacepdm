/**
 * Whether a key press landed in something the person is typing into. A
 * single-key shortcut ("/", "?") must not fire there, or it eats the
 * character they meant to type.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}
