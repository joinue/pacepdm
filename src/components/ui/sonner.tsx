"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { Loader2 } from "@/components/icons";

/** The coloured dot a toast carries in place of an icon. */
function Dot({ className }: { className: string }) {
  return <span aria-hidden="true" className={`block size-2.5 rounded-full ${className}`} />;
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="bottom-center"
      offset={28}
      // Under 600px Sonner uses its mobile offset. Bottom-centred, a toast would
      // otherwise sit on the home indicator now the page draws to the edge.
      mobileOffset={{ bottom: "calc(1rem + env(safe-area-inset-bottom))" }}
      icons={{
        success: <Dot className="bg-success" />,
        info: <Dot className="bg-info" />,
        warning: <Dot className="bg-warning" />,
        error: <Dot className="bg-destructive" />,
        loading: <Loader2 className="size-4 animate-spin text-muted-foreground" />,
      }}
      style={
        {
          "--normal-bg": "color-mix(in srgb, var(--card) 84%, transparent)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "transparent",
          "--border-radius": "1.375rem",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          // Sonner's own sheet is unlayered, so these need `!` to win.
          toast:
            "cn-toast gap-2.5! px-4.5! py-3! shadow-pop! backdrop-blur-2xl backdrop-saturate-150 font-medium!",
          icon: "m-0! size-4! justify-center!",
          actionButton: "rounded-full! bg-fill! text-primary! font-semibold!",
          cancelButton: "rounded-full! bg-fill! text-foreground!",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
