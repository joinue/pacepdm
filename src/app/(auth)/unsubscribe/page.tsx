import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { peekUnsubscribeType } from "@/lib/email/unsubscribe";
import { NOTIFICATION_TYPE_INFO } from "@/lib/notification-types";
import { UnsubscribeForm } from "./unsubscribe-form";

export const metadata = { title: "Unsubscribe" };

/**
 * Where the unsubscribe link in a notification email lands. Open without a
 * sign-in (lib/supabase/middleware.ts). Opening it changes nothing; the button
 * does, through /api/public/unsubscribe.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw : null;
  const type = peekUnsubscribeType(token);

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center bg-background px-6">
      <Logo variant="tile" size={44} className="mb-4" />
      <div className="w-full max-w-sm text-center">
        {token && type ? (
          <UnsubscribeForm token={token} label={NOTIFICATION_TYPE_INFO[type].label} />
        ) : (
          <>
            <h1 className="text-xl font-semibold tracking-tight">This link is not complete</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Open it again from the email, or choose what is emailed to you in your{" "}
              <Link href="/settings/notifications" className="underline underline-offset-4">
                notification settings
              </Link>
              .
            </p>
          </>
        )}
      </div>
    </div>
  );
}
