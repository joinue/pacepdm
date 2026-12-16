"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";

interface MentionUser {
  id: string;
  fullName: string;
  email: string;
}

interface MentionInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  id?: string;
}

function MentionInput({
  value,
  onChange,
  placeholder,
  rows = 3,
  className,
  id,
}: MentionInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [users, setUsers] = useState<MentionUser[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [mentionStart, setMentionStart] = useState<number | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Drop any search that has been scheduled but not yet fired.
   *
   * Leaving the mention context only sets `showDropdown` to false; a debounced
   * search queued by the previous keystroke would still land ~200ms later and
   * call `setShowDropdown(true)`, re-opening a picker the user had just
   * dismissed. Reachable by pressing Escape, hitting Enter, or typing past the
   * query cap within the debounce window.
   */
  const cancelPendingSearch = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const searchUsers = useCallback(async (query: string) => {
    if (query.length < 1) {
      setUsers([]);
      setShowDropdown(false);
      return;
    }
    try {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      setUsers(Array.isArray(data) ? data : []);
      setShowDropdown(Array.isArray(data) && data.length > 0);
      setSelectedIndex(0);
    } catch {
      setUsers([]);
      setShowDropdown(false);
    }
  }, []);

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart;
    onChange(newValue);

    // Detect if we're in a mention context
    const textBeforeCursor = newValue.slice(0, cursorPos);
    const atIndex = textBeforeCursor.lastIndexOf("@");

    if (atIndex >= 0) {
      // Only trigger if @ is at start or preceded by whitespace
      const charBefore = atIndex > 0 ? newValue[atIndex - 1] : " ";
      if (/\s/.test(charBefore) || atIndex === 0) {
        const query = textBeforeCursor.slice(atIndex + 1);
        // Stop if there's a newline after @ (user moved on)
        if (!query.includes("\n") && query.length <= 50) {
          setMentionStart(atIndex);
          if (debounceRef.current) clearTimeout(debounceRef.current);
          debounceRef.current = setTimeout(() => searchUsers(query), 200);
          return;
        }
      }
    }

    cancelPendingSearch();
    setShowDropdown(false);
    setMentionStart(null);
  }

  function selectUser(user: MentionUser) {
    if (mentionStart === null) return;
    cancelPendingSearch();
    const textarea = textareaRef.current;
    const cursorPos = textarea?.selectionStart ?? value.length;

    const before = value.slice(0, mentionStart);
    const after = value.slice(cursorPos);
    const newValue = `${before}@${user.fullName} ${after}`;

    onChange(newValue);
    setShowDropdown(false);
    setMentionStart(null);
    setUsers([]);

    // Restore focus and cursor position after React re-renders
    requestAnimationFrame(() => {
      if (textarea) {
        textarea.focus();
        const newPos = mentionStart + user.fullName.length + 2; // @Name + space
        textarea.setSelectionRange(newPos, newPos);
      }
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!showDropdown || users.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % users.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + users.length) % users.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      selectUser(users[selectedIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      dismiss();
    }
  }

  /** Shut the picker and forget the mention it was for. */
  const dismiss = useCallback(() => {
    cancelPendingSearch();
    setShowDropdown(false);
    setMentionStart(null);
  }, [cancelPendingSearch]);

  // Escape closes the list and nothing else. Heard at the window on the way
  // down, because the field is often inside a dialog, which would otherwise
  // take the same key as "close me". The dialog's own "close without saving?"
  // check (`useConfirmDiscard`) runs before this and stands aside for a field
  // that says its list is open, which is what `aria-expanded` below is for.
  useEffect(() => {
    if (!showDropdown) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      dismiss();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [showDropdown, dismiss]);

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return (
    <>
      <Textarea
        ref={textareaRef}
        id={id}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        rows={rows}
        className={className}
        aria-haspopup="listbox"
        aria-expanded={showDropdown && users.length > 0}
      />
      {/* The list floats over the page, anchored to the field. It used to be
          an absolutely placed box inside the field's own wrapper: a card or a
          dialog that clips its contents cut it off, and arrowing down the
          list scrolled that container to follow it, which moved the card.
          Mounted only while open, so closing it is immediate. */}
      {showDropdown && users.length > 0 && (
        <PopoverPrimitive.Root
          open
          modal={false}
          onOpenChange={(open, details) => {
            if (open) return;
            // A press in the field is the person placing the caret, not
            // leaving: the list stays, as it does while they type.
            const target = details.event.target;
            if (
              details.reason === "outside-press" &&
              target instanceof Node &&
              textareaRef.current?.contains(target)
            ) {
              return;
            }
            dismiss();
          }}
        >
          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Positioner
              anchor={textareaRef}
              side="bottom"
              align="start"
              sideOffset={4}
              className="isolate z-50"
            >
              <PopoverPrimitive.Popup
                data-slot="mention-list"
                // Focus stays in the field: the person is still typing.
                initialFocus={false}
                finalFocus={false}
                className="max-h-56 w-72 max-w-(--available-width) origin-(--transform-origin) overflow-y-auto rounded-menu bg-popover/95 p-1.5 text-popover-foreground shadow-pop outline-hidden backdrop-blur-xl backdrop-saturate-150"
              >
                {users.map((user, index) => (
                  <button
                    key={user.id}
                    type="button"
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors pointer-coarse:min-h-10",
                      index === selectedIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/50"
                    )}
                    onMouseDown={(e) => {
                      e.preventDefault(); // prevent textarea blur
                      selectUser(user);
                    }}
                    onMouseEnter={() => setSelectedIndex(index)}
                  >
                    <UserAvatar userId={user.id} name={user.fullName} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{user.fullName}</span>
                      <span
                        className={cn(
                          "block truncate text-xs",
                          index === selectedIndex
                            ? "text-accent-foreground/80"
                            : "text-muted-foreground"
                        )}
                      >
                        {user.email}
                      </span>
                    </span>
                  </button>
                ))}
              </PopoverPrimitive.Popup>
            </PopoverPrimitive.Positioner>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>
      )}
    </>
  );
}

export { MentionInput };
