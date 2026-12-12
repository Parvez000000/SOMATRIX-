import "server-only";

import type { Metadata, Viewport } from "next";

import { env } from "@/lib/env";
import { publicEnv } from "@/lib/public-env";

import { fontVariables } from "./fonts";
import "./globals.css";

const siteName = publicEnv.NEXT_PUBLIC_SITE_NAME;

export const metadata: Metadata = {
  metadataBase: new URL(env.APP_URL),
  title: { default: `${siteName}: Care That Comes to You.`, template: `%s | ${siteName}` },
  description:
    "Request a home visit from a verified physiotherapist in Delhi and Delhi NCR. Our team calls you to check the details, the fee and availability before anything is confirmed.",
  applicationName: siteName,
  formatDetection: { telephone: false, address: false, email: false },
  openGraph: { siteName, locale: "en_IN", type: "website" },
};

export const viewport: Viewport = {
  themeColor: "#FAF6EF",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={fontVariables}>
      <body className="bg-cream text-ink antialiased">
        <a
          href="#main"
          className="sr-only z-50 rounded-sm bg-paper px-4 py-3 font-semibold text-sage-700 underline focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
