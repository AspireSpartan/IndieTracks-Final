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

/** A one-button form that calls a server action with fixed values. */
export function ActionButton({ action, values, danger, children }: {
  action: (form: FormData) => Promise<void>;
  values: Record<string, string>;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <form action={action}>
      {Object.entries(values).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Submit danger={danger}>{children}</Submit>
    </form>
  );
}
