import type { Metadata } from "next";
import Link from "next/link";
import { requestLanguage } from "@/lib/i18n/server";
import { system } from "@/lib/i18n/system";

export async function generateMetadata(): Promise<Metadata> {
  return { title: system[await requestLanguage()].notFoundTitle };
}

export default async function NotFound() {
  const t = system[await requestLanguage()];
  return (
    <main className="oui-page max-w-3xl">
      <header className="mb-6">
        <h1 className="oui-title">{t.notFoundTitle}</h1>
      </header>
      <section className="oui-card flex flex-col items-start gap-3">
        <p className="text-base text-text-secondary">{t.notFoundText}</p>
        <Link href="/dashboard" className="oui-button oui-button-primary">
          {t.toDashboard}
        </Link>
      </section>
    </main>
  );
}
