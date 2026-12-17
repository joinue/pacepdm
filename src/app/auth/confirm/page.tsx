import { Suspense } from "react";
import { ConfirmForm } from "./confirm-form";

export const metadata = { title: "Continue" };

export default function ConfirmPage() {
  return (
    <Suspense>
      <ConfirmForm />
    </Suspense>
  );
}
