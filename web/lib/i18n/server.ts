import { cookies, headers } from "next/headers";
import { demoMode } from "../demo";
import { DEFAULT_LANGUAGE, LANGUAGE_COOKIE, parseLanguageChoice, resolveLanguage, type Language, type LanguageChoice } from "../language";

/**
 * The language of this request, for server components and metadata. The public demo
 * is one cached copy for every visitor, so it never reads the request and stays English.
 */
export async function requestLanguage(): Promise<Language> {
  if (demoMode()) return DEFAULT_LANGUAGE;
  try {
    const [jar, list] = await Promise.all([cookies(), headers()]);
    return resolveLanguage(jar.get(LANGUAGE_COOKIE)?.value, list.get("accept-language"));
  } catch (error) {
    // A render outside a request (unit tests) has no preference. Next.js' own
    // "this page is dynamic" signal must pass through.
    if (error instanceof Error && error.message.includes("outside a request scope")) return DEFAULT_LANGUAGE;
    throw error;
  }
}

/** What the language setting shows: the stored choice, or "auto". */
export async function requestLanguageChoice(): Promise<LanguageChoice> {
  if (demoMode()) return "auto";
  try {
    return parseLanguageChoice((await cookies()).get(LANGUAGE_COOKIE)?.value);
  } catch (error) {
    if (error instanceof Error && error.message.includes("outside a request scope")) return "auto";
    throw error;
  }
}
