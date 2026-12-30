import type { Metadata } from "next";
import { connection } from "next/server";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { emailDelivery } from "@/lib/email";

export const metadata: Metadata = { title: "Forgot your password?" };

export default async function ForgotPasswordPage() {
  await connection(); // The email settings are the running server's, not the build machine's.
  if (emailDelivery() === "off") {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">Forgot your password?</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Password reset is not available yet, because this site has no email set up.</p>
        </CardContent>
      </Card>
    );
  }
  return <ForgotPasswordForm />;
}
