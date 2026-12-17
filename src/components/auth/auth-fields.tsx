"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff } from "@/components/icons";
import { cn } from "@/lib/utils";

// Auth forms are filled in on phones more than anything else in the app, so
// their controls are a thumb's height there and the app's size from `sm` up.
// 16px text on a phone also stops iOS zooming into the field. The one place
// this size is stated.
const CONTROL = "h-11 text-base sm:h-9 sm:text-sm";

type InputProps = Omit<React.ComponentProps<typeof Input>, "className" | "id">;

/** A labelled field on an auth page. `aside` sits at the label's right, e.g. "Forgot password?". */
export function AuthField({
  label,
  aside,
  hint,
  ...input
}: InputProps & { label: string; aside?: React.ReactNode; hint?: string }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      <Input id={id} aria-describedby={hint ? hintId : undefined} className={CONTROL} {...input} />
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * A password field with a show/hide button. The button is in the tab order
 * and says what it does, so it works from a keyboard and a screen reader.
 * Pass `shown`/`onShownChange` to make two fields (new and confirm) reveal
 * together.
 */
export function PasswordField({
  label,
  aside,
  hint,
  shown: shownProp,
  onShownChange,
  ...input
}: Omit<InputProps, "type"> & {
  label: string;
  aside?: React.ReactNode;
  hint?: string;
  shown?: boolean;
  onShownChange?: (shown: boolean) => void;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const [ownShown, setOwnShown] = useState(false);
  const shown = shownProp ?? ownShown;
  const setShown = onShownChange ?? setOwnShown;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      <div className="relative">
        <Input
          id={id}
          type={shown ? "text" : "password"}
          aria-describedby={hint ? hintId : undefined}
          className={cn(CONTROL, "pr-11 sm:pr-10")}
          {...input}
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          aria-controls={id}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-2 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-4 focus-visible:ring-focus-ring sm:p-1.5"
        >
          {shown ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** The full-width primary or secondary button of an auth form. */
export function AuthButton({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "size">) {
  return <Button size="lg" className={cn("w-full", CONTROL, className)} {...props} />;
}
