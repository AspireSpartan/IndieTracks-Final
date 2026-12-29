import { PlayerProvider } from "@/components/player/player";
import { Header } from "@/components/shell/header";

export default function ListenerLayout({ children }: { children: React.ReactNode }) {
  return (
    <PlayerProvider>
      <div className="flex min-h-screen flex-col bg-linear-to-tr from-panel to-black">
        <Header />
        {children}
        <footer className="mt-auto bg-surface p-4 pb-28 text-center text-sm">
          IndieTracks is open source under the MIT License.
        </footer>
      </div>
    </PlayerProvider>
  );
}
