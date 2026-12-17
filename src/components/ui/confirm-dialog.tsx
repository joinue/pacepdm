"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ConfirmOptions {
  /** The question, naming the thing: "Delete PRT-00001?" */
  title: string;
  /** What happens, and whether it can be undone. */
  description?: ReactNode;
  /** The verb on the button: "Delete", "Revoke", "Close ECO". */
  confirmLabel: string;
  /** Red button, for something that removes or ends. Default true. */
  destructive?: boolean;
}

/**
 * A confirmation before a step that is hard to take back.
 *
 * ```tsx
 * const [confirm, confirmDialog] = useConfirm();
 * async function remove() {
 *   if (!(await confirm({ title: `Delete ${name}?`, confirmLabel: "Delete" }))) return;
 *   …
 * }
 * return <>{…}{confirmDialog}</>;
 * ```
 *
 * Use it instead of `window.confirm`, which cannot say what will be lost in
 * the app's own words and blocks the whole tab. Keep it for steps that lose
 * something; a confirmation on every click teaches people to click through.
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const settle = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOptions(null);
  }, []);

  const confirm = useCallback((next: ConfirmOptions) => {
    // A second ask while one is open answers the first with "no".
    resolver.current?.(false);
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const dialog = (
    <AlertDialog
      open={options !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{options?.title}</AlertDialogTitle>
          {options?.description && (
            <AlertDialogDescription>{options.description}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={options?.destructive === false ? "default" : "destructive"}
            onClick={() => settle(true)}
          >
            {options?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return [confirm, dialog];
}
