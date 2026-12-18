import type { Metadata, Viewport } from "next";
import { THEME_COLOR } from "@/lib/theme-color";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { FormQoL } from "@/components/providers/form-qol";
import { TimeZoneCookie } from "@/components/providers/time-zone-cookie";
import { InstallPromptListener } from "@/components/providers/install-prompt-listener";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PACE PDM",
  description: "Product Data Management by PACE Technologies",
  icons: {
    icon: [
      { url: "/images/favicon/favicon.ico", sizes: "any" },
      { url: "/images/favicon/favicon.svg", type: "image/svg+xml" },
      { url: "/images/favicon/favicon-96x96.png", sizes: "96x96", type: "image/png" },
    ],
    apple: "/images/favicon/apple-touch-icon.png",
  },
  manifest: "/images/favicon/site.webmanifest",
  // Added to an iPhone's home screen, the app opens without Safari's bars and
  // draws under a see-through status bar. The shell pads itself clear of it.
  appleWebApp: {
    title: "PACE PDM",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  // Draw to the screen's edges, under the notch and the home indicator, so the
  // frame colour fills them instead of a letterbox. Without this every
  // env(safe-area-inset-*) is zero, so the padding that keeps content clear of
  // them does nothing.
  viewportFit: "cover",
  // What the server can know before the theme is read; ThemeColorSync in
  // theme-provider.tsx points both at the person's chosen theme once it is.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          storageKey="pace-pdm-theme"
        >
          <TooltipProvider>{children}</TooltipProvider>
          <Toaster />
          <FormQoL />
          <TimeZoneCookie />
          <InstallPromptListener />
        </ThemeProvider>
      </body>
    </html>
  );
}
