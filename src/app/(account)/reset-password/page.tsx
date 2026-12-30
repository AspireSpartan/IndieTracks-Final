import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// The token is in the address, so the next site must not receive it in a referrer.
export const metadata: Metadata = { title: "Reset password", referrer: "no-referrer" };

type Props = {
  searchParams: Promise<{ token?: string | string[]; error?: string | string[] }>;
};

export default async function ResetPasswordPage({ searchParams }: Props) {
  const { token, error } = await searchParams;
  if (error !== undefined || typeof token !== "string" || token === "") {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">Reset your password</h1>
          </CardTitle>
          <CardDescription>This link has expired or was already used.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/forgot-password" className="text-sm text-brand hover:underline">
            Get a new reset link
          </Link>
        </CardContent>
      </Card>
    );
  }
  return <ResetPasswordForm token={token} />;
}
