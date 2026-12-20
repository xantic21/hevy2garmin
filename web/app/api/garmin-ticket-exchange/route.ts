import { NextResponse } from "next/server";
import { exchangeTicket } from "@/lib/garmin-login-worker";
import { assertVaultWritable } from "@/lib/credential-vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/garmin-ticket-exchange
 * Body: { ticket: "ST-..." }
 *
 * The manual sign-in fallback's ticket exchange (#685). In this fork the browser always
 * posts the ticket here, never to a Worker: with H2G_DIRECT_GARMIN_LOGIN on, garmin-auth's
 * in-process Worker code exchanges it with Garmin; otherwise this server forwards it to the
 * owner's own configured Worker. The DI tokens come back in the Worker's shape, so the
 * browser hands them to /api/garmin-ticket exactly as on the Worker path.
 */
export async function POST(request: Request) {
  // The tokens this would obtain could not be stored encrypted: do not spend the ticket with Garmin.
  try {
    assertVaultWritable();
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 });
  }
  // Fork: the exchange always runs here (direct, or via the owner's own Worker),
  // so the browser never posts a Garmin ticket to a third-party service.
  let ticket = "";
  try {
    const body = (await request.json()) as { ticket?: unknown };
    ticket = typeof body.ticket === "string" ? body.ticket.trim() : "";
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!ticket.startsWith("ST-")) {
    return NextResponse.json({ error: "Missing or malformed ticket." }, { status: 400 });
  }
  const r = await exchangeTicket(ticket);
  if (r.status !== "success" || !r.di_token || !r.di_refresh_token || !r.di_client_id) {
    return NextResponse.json({ error: r.message ?? "That ticket could not be exchanged." }, { status: 502 });
  }
  return NextResponse.json({ di_token: r.di_token, di_refresh_token: r.di_refresh_token, di_client_id: r.di_client_id });
}
