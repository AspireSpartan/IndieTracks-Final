import "server-only";
import { emailDelivery } from "@/lib/email";
import { ResendVerificationButton } from "./resend-verification-button";

/** Shown to an unverified account. Uses a `<p>` title so each page keeps one `<h1>`. */
export function VerifyEmailNotice({ email }: { email: string }) {
  const off = emailDelivery() === "off";
  return (
    <section className="grid gap-3 rounded-lg border border-pink bg-surface p-6 shadow-md">
      <p className="text-lg font-semibold text-white">Verify your email address</p>
      <p className="text-dim [overflow-wrap:anywhere]">
        {off ? (
          "This site has no email set up yet, so addresses can't be verified."
        ) : (
          <>To verify {email}, open the link in our email or send a new one.</>
        )}{" "}
        You can listen and use your library now. Uploading and publishing need a verified address.
      </p>
      {!off && <ResendVerificationButton email={email} />}
    </section>
  );
}
