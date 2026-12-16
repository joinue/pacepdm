import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full px-3 py-2 text-base leading-normal md:text-sm rounded-control border border-transparent bg-field transition-[background-color,border-color,box-shadow] duration-160 ease-out outline-none placeholder:text-muted-foreground hover:not-focus-visible:not-disabled:bg-field-hover focus-visible:border-primary focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-4 aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  );
}

export { Textarea };
