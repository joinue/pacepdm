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
  const { dark, mounted, toggle } = useThemeToggle();

  return <ThemeKnob dark={dark} mounted={mounted} onClick={toggle} className={className} />;
}

/**
 * The theme and the one way to flip it, for the switch in the top bar and
 * the "Dark mode" row in the account menu on a phone.
 */
export function useThemeToggle() {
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

  return { dark, mounted, toggle };
}

/**
 * The switch itself. `decorative` draws it without a control of its own, for
 * a menu row that is already the switch.
 */
export function ThemeKnob({
  dark,
  mounted,
  onClick,
  className,
  decorative,
}: {
  dark: boolean;
  mounted: boolean;
  onClick?: () => void;
  className?: string;
  decorative?: boolean;
}) {
  const Tag = decorative ? "span" : "button";
  return (
    <Tag
      {...(decorative
        ? { "aria-hidden": true }
        : {
            type: "button" as const,
            role: "switch",
            "aria-checked": dark,
            "aria-label": "Dark mode",
            title: dark ? "Switch to light mode" : "Switch to dark mode",
            onClick,
          })}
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
    </Tag>
  );
}
