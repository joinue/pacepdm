"use client";

import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "@/components/icons";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { cn } from "@/lib/utils";

type ThemeChoice = "light" | "dark" | "system";

/**
 * Two switch rows for the account menu: "Dark mode", and "Match system" to
 * follow the computer's setting. Flipping dark mode picks a fixed theme, so
 * it also stops matching the system. The screen cross-fades between themes
 * (View Transitions, where the browser has them).
 */
export function ThemeMenuItems() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const mounted = useHasMounted();
  const dark = mounted && resolvedTheme === "dark";
  const system = mounted && theme === "system";

  function choose(next: ThemeChoice) {
    const resolved =
      next === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : next;
    const apply = () => {
      // next-themes applies the class in an effect, after the view
      // transition has taken its snapshot, so apply it here as well.
      const root = document.documentElement;
      root.classList.remove("light", "dark");
      root.classList.add(resolved);
      root.style.colorScheme = resolved;
      setTheme(next);
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced || resolved === resolvedTheme) apply();
    else document.startViewTransition(apply);
  }

  return (
    <>
      <DropdownMenuItem
        closeOnClick={false}
        onClick={() => choose(dark ? "light" : "dark")}
        aria-label={`Dark mode, ${dark ? "on" : "off"}`}
      >
        <Moon className="w-4 h-4 mr-2" />
        Dark mode
        <ThemeKnob on={dark} mounted={mounted} className="ml-auto">
          {dark ? <Moon className="size-2.5" /> : <Sun className="size-2.5" />}
        </ThemeKnob>
      </DropdownMenuItem>
      <DropdownMenuItem
        closeOnClick={false}
        onClick={() => choose(system ? (dark ? "dark" : "light") : "system")}
        aria-label={`Match system, ${system ? "on" : "off"}`}
      >
        <Monitor className="w-4 h-4 mr-2" />
        Match system
        <ThemeKnob on={system} mounted={mounted} className="ml-auto" />
      </DropdownMenuItem>
    </>
  );
}

/** The iOS-style switch, drawn inside a menu row that is itself the control. */
function ThemeKnob({
  on,
  mounted,
  className,
  children,
}: {
  on: boolean;
  mounted: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex h-5 w-8.5 shrink-0 items-center rounded-full p-0.5 transition-colors duration-260 ease-out",
        on ? "bg-primary" : "bg-fill-hover",
        !mounted && "invisible",
        className
      )}
    >
      <span
        className={cn(
          "grid size-4 place-content-center rounded-full bg-white text-muted-foreground shadow-thumb transition-[translate] duration-260 ease-spring",
          on && "translate-x-3.5"
        )}
      >
        {children}
      </span>
    </span>
  );
}
