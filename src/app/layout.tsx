import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "IndieTracks", template: "%s | IndieTracks" },
  description: "Music streaming for local artists and DJ producers.",
  icons: { icon: "/indietracks-logo.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
