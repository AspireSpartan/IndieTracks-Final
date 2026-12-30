import Form from "next/form";
import { Search } from "lucide-react";

// A GET form to /search. Form changes the page without a reload, so the player keeps playing.
export function SearchBox() {
  return (
    <Form action="/search" role="search" className="flex w-full items-center gap-2 sm:w-72">
      <input
        type="search"
        name="q"
        aria-label="Search tracks"
        placeholder="Search tracks"
        required
        minLength={2}
        maxLength={100}
        className="min-w-0 flex-1 rounded-full bg-surface px-4 py-2 text-white placeholder:text-dim"
      />
      <button type="submit" aria-label="Search" className="rounded-full bg-surface p-2 text-soft hover:text-white">
        <Search className="size-5" aria-hidden="true" />
      </button>
    </Form>
  );
}
