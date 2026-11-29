import { str, strictOperatorRoute } from "@/lib/strict-ops-route";
import { strictEvidence } from "@/lib/strict-evidence";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Two paced Garmin reads; within every Vercel plan.
export const maxDuration = 60;

/**
 * POST /api/strict/evidence {journalId}
 * Before (original backup), intended (journal) and after (a fresh read) of the
 * merge that journal entry belongs to, compared, with a verdict and a SHA-256.
 * READ-ONLY. POST with the operator routes' same-origin JSON rule and sign-in,
 * because it makes Garmin calls on the signed-in user's behalf.
 */
export async function POST(request: Request) {
  return strictOperatorRoute(
    request,
    async (sql, body) => {
      const journalId = str(body.journalId);
      if (!journalId) return { refused: "journalId is required" };
      return await strictEvidence(sql, journalId);
    },
    { mutating: true },
  );
}
