import { WarpBackground } from "@/components/ui/warp-background";

// No redirect here: someone who is signed in may open a link from an email.
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <WarpBackground>
      <main className="flex min-h-screen items-center justify-center p-4">{children}</main>
    </WarpBackground>
  );
}
