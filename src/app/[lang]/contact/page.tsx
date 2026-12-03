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
    <div className="mx-auto max-w-[620px] px-4 pb-10 pt-14">
      <h1 className="display text-[2.4rem] sm:text-[3rem]">{t["contact.title"]}</h1>
      <p className="mb-8 mt-2 text-[16px] text-muted">{t[STATIC ? "contact.staticBody" : "contact.body"]}</p>
      <ContactForm />
    </div>
  );
}
