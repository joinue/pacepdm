import Link from "next/link";
import { Compass } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/ui/page-container";

/**
 * A page inside the signed-in app that is not there: a record that does not
 * exist, or a section this workspace has switched off. Without this, a
 * `notFound()` from a dashboard page lands outside the app's shell.
 */
export default function DashboardNotFound() {
  return (
    <PageContainer>
      <EmptyState
        icon={Compass}
        title="This page is not here"
        description="It may have been removed, or it belongs to a part of the app this workspace has switched off."
      />
      <div className="flex justify-center">
        <Link href="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to Home
        </Link>
      </div>
    </PageContainer>
  );
}
