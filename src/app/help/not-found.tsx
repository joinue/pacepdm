import Link from "next/link";
import { HelpSearch } from "@/components/help/help-search";

export default function HelpNotFound() {
  return (
    <div className="px-6 pt-20 pb-24">
      <div className="mx-auto max-w-xl text-center">
        <h1 className="text-3xl font-semibold tracking-tight">There is no help article here</h1>
        <p className="mt-3 leading-relaxed text-muted-foreground">
          It may have moved. Search for it, or start from the{" "}
          <Link
            href="/help"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            help center
          </Link>
          .
        </p>
        <HelpSearch className="mt-8" />
      </div>
    </div>
  );
}
