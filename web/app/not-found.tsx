import Link from "next/link";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="oui-page max-w-3xl">
      <header className="mb-6">
        <h1 className="oui-title">Page not found</h1>
      </header>
      <section className="oui-card flex flex-col items-start gap-3">
        <p className="text-base text-text-secondary">There is no page at this address. Nothing was changed.</p>
        <Link href="/dashboard" className="oui-button oui-button-primary">
          Go to the dashboard
        </Link>
      </section>
    </main>
  );
}
