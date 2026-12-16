"use client";

import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { cn } from "@/lib/utils";

/**
 * Light/dark as an iOS switch: the knob slides, and the screen cross-fades
 * between the two themes (View Transitions, where the browser has them).
 */
export function ThemeSwitch({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useHasMounted();
  const dark = mounted && resolvedTheme === "dark";

  function toggle() {
    const next = dark ? "light" : "dark";
    const apply = () => {
      // next-themes applies the class in an effect, after the view
      // transition has taken its snapshot, so apply it here as well.
      const root = document.documentElement;
      root.classList.remove("light", "dark");
      root.classList.add(next);
      root.style.colorScheme = next;
      setTheme(next);
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced) apply();
    else document.startViewTransition(apply);
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={toggle}
      className={cn(
        "relative inline-flex h-5 w-8.5 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-260 ease-out outline-none focus-visible:ring-4 focus-visible:ring-focus-ring",
        dark ? "bg-primary" : "bg-fill-hover",
        !mounted && "invisible",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-4 place-content-center rounded-full bg-white text-muted-foreground shadow-thumb transition-[translate] duration-260 ease-spring",
          dark && "translate-x-3.5"
        )}
      >
        {dark ? <Moon className="size-2.5" /> : <Sun className="size-2.5" />}
      </span>
    </button>
  );
}
