"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "@/lib/utils";

/**
 * An on/off switch, for a setting that takes effect as a whole: "Send
 * reminders and digests". A checkbox is for choosing items from a list or
 * agreeing to something; a switch says a thing is running or not.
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
