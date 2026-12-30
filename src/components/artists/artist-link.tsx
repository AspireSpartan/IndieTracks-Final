import Link from "next/link";

/** An artist's name that opens their page. Without a profile there is no page, so the name is plain text. */
export function ArtistLink({ id, name, className }: { id: string | null; name: string; className?: string }) {
  if (!id) return <>{name}</>;
  // The focus ring is drawn inside the name: most of these lines are truncated, which would cut off an outer ring.
  return (
    <Link href={`/artists/${id}`} className={`${className ?? ""} hover:text-white hover:underline focus-visible:-outline-offset-2`.trim()}>
      {name}
    </Link>
  );
}
