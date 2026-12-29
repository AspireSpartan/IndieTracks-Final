import Image from "next/image";
import Link from "next/link";

export default function WelcomePage() {
  return (
    <main className="relative flex min-h-screen items-center overflow-hidden">
      <div
        aria-hidden
        className="absolute -left-1/4 -top-1/4 size-[90vmax] rounded-full bg-[radial-gradient(closest-side,var(--color-glow),transparent)] opacity-70"
      />
      <div className="relative mx-auto grid w-full max-w-7xl items-center gap-12 px-6 py-16 lg:grid-cols-2">
        <div className="text-center lg:text-left">
          <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
            Welcome to <span className="text-brand">Indie</span>Tracks
          </h1>
          <p className="mt-6 text-lg leading-7 text-dim">
            A music streaming platform for local artists and DJ producers. Listen as a fan, or apply as a producer to
            share your own tracks.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-4 lg:justify-start">
            <Link href="/home" className="rounded-md bg-white px-6 py-3 font-semibold text-gray-800 hover:bg-gray-100">
              Start listening
            </Link>
            <Link href="/register" className="rounded-md border border-white/40 px-6 py-3 font-semibold hover:bg-white/10">
              Create an account
            </Link>
          </div>
        </div>
        <Image
          src="/indietrackspic.svg"
          alt="IndieTracks logo"
          width={560}
          height={560}
          priority
          className="mx-auto w-full max-w-md rounded-lg shadow-2xl"
        />
      </div>
    </main>
  );
}
