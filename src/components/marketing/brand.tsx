import Link from "next/link";
import { cn } from "@/lib/utils";

export function Brand({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/pdm-mark-white.svg" alt="" className="h-6 w-6" />
      <span className="text-sm font-semibold tracking-tight">PACE PDM</span>
    </Link>
  );
}
