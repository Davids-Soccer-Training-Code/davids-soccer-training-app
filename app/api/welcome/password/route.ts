import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

import { newPasswordProblem, welcomeStep } from "@/lib/loginRules";
import { countCrmPlayers, loadLiveLogin, setOwnPassword } from "@/lib/loginStore";
import { getViewerFromRequest } from "@/lib/viewer";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function POST(req: NextRequest) {
  const viewer = await getViewerFromRequest(req);
  if (!viewer) return json({ error: "Please sign in again." }, 401);

  const body = (await req.json().catch(() => null)) as
    | { password?: unknown; confirm?: unknown }
    | null;
  const password = typeof body?.password === "string" ? body.password : "";
  const confirm = typeof body?.confirm === "string" ? body.confirm : "";

  const problem = newPasswordProblem(password, confirm);
  if (problem) return json({ error: problem }, 400);

  const live = await loadLiveLogin(viewer.loginId);
  if (!live) return json({ error: "Please sign in again." }, 401);
  if (welcomeStep(live) !== "password") {
    return json({ error: "Your password is already set." }, 409);
  }
  if (await bcrypt.compare(password, live.passwordHash)) {
    return json({ error: "Choose a new password, not the temporary one." }, 400);
  }

  const hasPlayers =
    viewer.kind === "parent" && (await countCrmPlayers(viewer.crmParentId)) > 0;
  await setOwnPassword(viewer.loginId, await bcrypt.hash(password, 10), !hasPlayers);

  return json({ next: hasPlayers ? "players" : "done" });
}
