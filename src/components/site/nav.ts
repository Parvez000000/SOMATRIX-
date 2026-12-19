import { publicEnv } from "@/lib/public-env";

/** Main navigation, in reading order. */
export const MAIN_NAV = [
  { href: "/", label: "Home" },
  { href: "/services", label: "Services" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/faq", label: "Questions" },
  { href: "/about", label: "About us" },
  { href: "/contact", label: "Contact" },
] as const;

export const LEGAL_NAV = [
  { href: "/privacy", label: "Privacy notice" },
  { href: "/terms", label: "Terms of service" },
  { href: "/cancellation-policy", label: "Cancellation and rescheduling" },
  { href: "/practitioner-verification", label: "How we verify practitioners" },
] as const;

export const BOOK_HREF = "/book";
export const BOOK_LABEL = "Book a Home Visit";

/** Support contact from the environment. Undefined when not set (development). */
export function supportContact(): {
  phone?: { display: string; href: string };
  email?: { display: string; href: string };
} {
  const phone = publicEnv.NEXT_PUBLIC_SUPPORT_PHONE;
  const email = publicEnv.NEXT_PUBLIC_SUPPORT_EMAIL;
  return {
    phone: phone ? { display: phone, href: `tel:${phone.replace(/[\s-]/g, "")}` } : undefined,
    email: email ? { display: email, href: `mailto:${email}` } : undefined,
  };
}
