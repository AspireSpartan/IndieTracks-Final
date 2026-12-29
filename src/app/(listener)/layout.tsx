import { LibraryProvider } from "@/components/library/library-provider";
import { PlayerProvider } from "@/components/player/player";
import { Header } from "@/components/shell/header";
import { getLibraryState } from "@/lib/library";
import { getViewer } from "@/lib/session";

export default async function ListenerLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  // Only the viewer's own id goes in, so the state is always theirs.
  const library = viewer ? await getLibraryState(viewer.id) : { favoriteIds: [], playlists: [] };

  return (
    <LibraryProvider signedIn={Boolean(viewer)} favoriteIds={library.favoriteIds} playlists={library.playlists}>
      <PlayerProvider>
        <div className="flex min-h-screen flex-col bg-linear-to-tr from-panel to-black">
          <Header />
          {children}
          <footer className="mt-auto bg-surface p-4 pb-28 text-center text-sm">
            IndieTracks is open source under the MIT License.
          </footer>
        </div>
      </PlayerProvider>
    </LibraryProvider>
  );
}
