import { redirect } from "next/navigation";
import { WarpBackground } from "@/components/ui/warp-background";
import { getViewer } from "@/lib/session";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getViewer()) redirect("/home");
  return (
    <WarpBackground>
      <main className="flex min-h-screen items-center justify-center p-4">{children}</main>
    </WarpBackground>
  );
}
