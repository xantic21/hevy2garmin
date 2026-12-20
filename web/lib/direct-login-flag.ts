/**
 * H2G_DIRECT_GARMIN_LOGIN: Garmin sign-in runs on this server, and the login Worker is never
 * contacted (#685). For a server that can reach Garmin itself; Garmin may block the sign-in
 * from some cloud IPs, in which case the owner's own Worker is the fallback. This fork's
 * Vercel production runs with it on. Off unless set to a true value.
 */
export function directGarminLogin(): boolean {
  return /^(1|true|yes|on)$/i.test((process.env.H2G_DIRECT_GARMIN_LOGIN ?? "").trim());
}
