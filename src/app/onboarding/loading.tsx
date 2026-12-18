import { Logo } from "@/components/layout/logo";

// The page reads the caller's memberships before it knows what to show. Just
// the mark, breathing: the setup screen that usually follows says the rest.
export default function OnboardingLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background" aria-busy="true">
      <Logo variant="tile" size={40} className="motion-safe:animate-pulse" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
