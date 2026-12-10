import { SiteFooter } from "@/components/ui/SiteFooter";
import { SiteHeader } from "@/components/ui/SiteHeader";
import { StickyMobileBar } from "@/components/ui/StickyMobileBar";

/** Frame for the public site: header, footer and the phone sticky bar. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="focus:outline-none">
        {children}
      </main>
      <SiteFooter />
      <StickyMobileBar />
    </>
  );
}
