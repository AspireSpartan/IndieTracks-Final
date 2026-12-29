"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-3xl font-bold">Something went wrong</h1>
      <p className="text-dim">The page could not load. If you are setting up the project, check the terminal for details.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
