import type { Metadata } from "next";

import { publicEnv } from "@/lib/public-env";

import "./globals.css";

export const metadata: Metadata = {
  title: publicEnv.NEXT_PUBLIC_SITE_NAME,
  description: "Care That Comes to You.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
