import { notFound } from "next/navigation";
import { ContactForm } from "@/components/ContactForm";
import { getDictionary } from "@/lib/i18n/dictionary";
import { hasLocale } from "@/lib/i18n/locales";
import { titleFrom } from "@/lib/i18n/meta";
import { STATIC } from "@/lib/mode";
import { Sticker, MarkUnderline, Note } from "@/components/home2/Stickers";

// Canonical address, translations and social card like every other page (and listed in the sitemap).
export const generateMetadata = titleFrom("contact.title", { path: "/contact", description: STATIC ? "contact.staticBody" : "contact.body" });

// Both builds: the server build stores the message; the static one opens the
// visitor's own email app with it, so it never passes through this site.
export default async function Contact({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = await getDictionary(lang);
  return (
    <div className="doc doc-wide doc-narrow">
      <div className="tp-main">
        <header className="tp-head">
          <Sticker k="heart" size={84} rot={-8} className="tp-stk" />
          <div className="tp-head-copy">
            <h1 className="tp-title">{t["contact.title"]}<MarkUnderline className="tp-mk" /></h1>
            <p className="tp-lede">{t[STATIC ? "contact.staticBody" : "contact.body"]}</p>
          </div>
        </header>
        <p className="tp-note" aria-hidden><Note>a real person reads every message</Note></p>
        <div className="doc-body tp-work contact-tray"><ContactForm /></div>
      </div>
    </div>
  );
}
