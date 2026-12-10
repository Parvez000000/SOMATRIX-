/**
 * Fonts are downloaded at build time by next/font and served from this site,
 * so no font request ever goes to a third party at runtime. Sizes are
 * adjusted against the fallback to avoid layout shift.
 */
import { Lora, Noto_Sans_Devanagari, Nunito_Sans } from "next/font/google";

export const lora = Lora({
  subsets: ["latin"],
  weight: ["600"],
  style: ["normal"],
  display: "swap",
  variable: "--font-lora",
});

export const nunitoSans = Nunito_Sans({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-nunito",
});

/** Fallback so Hindi can be added later. Not preloaded: only fetched when Devanagari text appears. */
export const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "600"],
  display: "swap",
  preload: false,
  variable: "--font-devanagari",
});

export const fontVariables = `${lora.variable} ${nunitoSans.variable} ${notoDevanagari.variable}`;
