import type { Metadata } from "next";
import Link from "next/link";
import { VerifyEmailNotice } from "@/components/auth/verify-email-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Verify email" };

type Props = {
  searchParams: Promise<{ error?: string | string[] }>;
};

export default async function VerifyEmailPage({ searchParams }: Props) {
  const { error } = await searchParams;
  const failed = error !== undefined;
  const viewer = await getViewer();

  if (viewer?.emailVerified) {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">Verify your email</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <p>Your email address is verified.</p>
          <Link href="/home" className="text-brand hover:underline">
            Go to IndieTracks
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (viewer) {
    return (
      <div className="grid w-full max-w-md gap-4">
        <h1 className="text-center text-xl font-semibold text-white">Verify your email</h1>
        {failed && <p role="alert" className="text-sm text-red-400">This link has expired or is not valid.</p>}
        <VerifyEmailNotice email={viewer.email} />
      </div>
    );
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">Verify your email</h1>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {failed ? (
          <>
            <p role="alert" className="text-red-400">This link has expired or is not valid.</p>
            <p>Log in and open Studio to get a new link.</p>
          </>
        ) : (
          <p>If you opened the link from your email, your address is now verified.</p>
        )}
        <Link href="/login" className="text-brand hover:underline">
          Log in
        </Link>
      </CardContent>
    </Card>
  );
}
