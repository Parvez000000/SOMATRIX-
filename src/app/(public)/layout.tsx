import { SiteFooter } from "@/components/ui/SiteFooter";
import { SiteHeader } from "@/components/ui/SiteHeader";
import { StickyMobileBar } from "@/components/ui/StickyMobileBar";
import { WhatsAppButton } from "@/components/ui/WhatsAppButton";

/** Frame for the public site: header, footer, the phone sticky bar and the WhatsApp button. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="focus:outline-none">
        {children}
      </main>
      <SiteFooter />
      <StickyMobileBar />
      <WhatsAppButton />
    </>
  );
}
