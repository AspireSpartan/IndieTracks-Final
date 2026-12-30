import { useId } from "react";

/** Checkboxes for the genres a producer can put on a track. The form reads them as `genreIds`. */
export function GenrePicker({ genres, selected = [] }: { genres: { id: string; name: string }[]; selected?: string[] }) {
  const hintId = useId();
  return (
    <fieldset aria-describedby={hintId} className="grid gap-3">
      <legend className="mb-1 text-sm font-medium">Genres</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {genres.map((genre) => (
          <label key={genre.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="genreIds"
              value={genre.id}
              defaultChecked={selected.includes(genre.id)}
              className="size-4 accent-pink"
            />
            {genre.name}
          </label>
        ))}
      </div>
      <p id={hintId} className="text-xs text-dim">
        Choose up to 3. A draft can wait, but a track needs a genre to be published.
      </p>
    </fieldset>
  );
}
