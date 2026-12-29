"use client";

import { useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "./button";

const noSubscription = () => () => {};

function Submit({ children, danger, needsScript }: { children: React.ReactNode; danger?: boolean; needsScript: boolean }) {
  const { pending } = useFormStatus();
  // False in the server HTML and while React attaches the handlers, then true.
  const interactive = useSyncExternalStore(noSubscription, () => true, () => false);
  return (
    // While pending the button is only marked disabled, so the keyboard focus stays on it.
    <Button
      type="submit"
      size="sm"
      variant={danger ? "destructive" : "secondary"}
      disabled={needsScript && !interactive}
      aria-disabled={pending || undefined}
      className="aria-disabled:opacity-50"
      onClick={pending ? (event) => event.preventDefault() : undefined}
    >
      {children}
    </Button>
  );
}

/** A one-button form that calls a server action with fixed values. With `confirm`, the browser asks first and "Cancel" sends nothing. */
export function ActionButton({ action, values, danger, confirm, children }: {
  action: (form: FormData) => Promise<void>;
  values: Record<string, string>;
  danger?: boolean;
  confirm?: string;
  children: React.ReactNode;
}) {
  return (
    <form
      action={action}
      onSubmit={confirm ? (event) => { if (!window.confirm(confirm)) event.preventDefault(); } : undefined}
    >
      {Object.entries(values).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Submit danger={danger} needsScript={Boolean(confirm)}>{children}</Submit>
    </form>
  );
}
