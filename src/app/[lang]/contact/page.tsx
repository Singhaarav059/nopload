import { notFound } from "next/navigation";
import { ContactForm } from "@/components/ContactForm";
import { getDictionary } from "@/lib/i18n/dictionary";
import { hasLocale } from "@/lib/i18n/locales";
import { titleFrom } from "@/lib/i18n/meta";
import { STATIC } from "@/lib/mode";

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
          <h1 className="tp-title">{t["contact.title"]}</h1>
          <p className="tp-lede">{t[STATIC ? "contact.staticBody" : "contact.body"]}</p>
        </header>
        <div className="doc-body"><ContactForm /></div>
      </div>
    </div>
  );
}
