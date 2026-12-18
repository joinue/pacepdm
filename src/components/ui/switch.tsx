"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "@/lib/utils";

/**
 * An on/off switch: it turns a part of the workspace on or off, on a settings
 * page ("Send reminders and digests", "Block self-approval", a section).
 *
 * Everything else is a Checkbox: an option on a record, saved with its form
 * (a lifecycle state is "Initial"), a pick from a list (permissions, members,
 * files), an agreement ("check this file in anyway"), and a grid of ticks
 * (notification preferences), where rows of switches are heavy to scan.
 *
 * It renders `role="switch"`, so name it as any control: wrap it and its text
 * in a <label>, or point a <Label htmlFor> at its id.
 */
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full bg-input p-0.5 transition-colors duration-200 ease-ios outline-none after:absolute after:-inset-x-2 after:-inset-y-2 focus-visible:ring-4 focus-visible:ring-focus-ring data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-45 aria-invalid:ring-3 aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="block size-5 rounded-full bg-card shadow-sm dark:bg-foreground transition-transform duration-260 ease-spring data-checked:translate-x-4"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
