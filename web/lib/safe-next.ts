/**
 * Where a sign-in may send the browser next: a path on this site, nothing else.
 *
 * Checking for a leading "/" and refusing "//" is not enough. Browsers read a
 * backslash as a slash and drop tabs and line breaks from URLs, so
 * "/\evil.example" and "/\t/evil.example" start with a single "/" and still
 * leave the site. The value is therefore refused if it holds a backslash or a
 * control character, and kept only if resolving it against a placeholder origin
 * stays on that origin. Shared by the login form, POST /api/login and the
 * proxy, so the three can never disagree.
 */
export const SAFE_NEXT_DEFAULT = "/dashboard";

const PLACEHOLDER_ORIGIN = "https://next.invalid";
const BACKSLASH_OR_CONTROL = /[\\\u0000-\u001f\u007f]/;

export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || BACKSLASH_OR_CONTROL.test(raw)) return SAFE_NEXT_DEFAULT;
  try {
    return new URL(raw, PLACEHOLDER_ORIGIN).origin === PLACEHOLDER_ORIGIN ? raw : SAFE_NEXT_DEFAULT;
  } catch {
    return SAFE_NEXT_DEFAULT;
  }
}
