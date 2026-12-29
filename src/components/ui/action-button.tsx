"use client";

import { useFormStatus } from "react-dom";
import { Button } from "./button";

function Submit({ children, danger }: { children: React.ReactNode; danger?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant={danger ? "destructive" : "secondary"} disabled={pending}>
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
      <Submit danger={danger}>{children}</Submit>
    </form>
  );
}
