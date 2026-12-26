import type { Metadata } from "next";
import { access } from "@/lib/i18n/access";
import { requestLanguage } from "@/lib/i18n/server";

// The sign-in page is a client component, which cannot export metadata.
export async function generateMetadata(): Promise<Metadata> {
  return { title: access[await requestLanguage()].loginTitle };
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
