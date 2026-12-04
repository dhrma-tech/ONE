// POST /api/sync/github: Sync now (owner's Bearer session) or x-sync-secret: $SYNC_SECRET (scripts, Actions).
// The daily cron and the connector's one_sync call runGithubSync directly.
import { env, HttpError, json, type Handler } from "../http.js";
import { requireUser, supabaseConfigured } from "../auth.js";
import { AlreadyRunning, runGithubSync, syncSecretOk, type Trigger } from "../sync/run.js";

export const syncGithub: Handler = async (req) => {
  if (!supabaseConfigured()) return json({ error: "needs_supabase" }, 409);
  let trigger: Trigger;
  let uid = env("ONE_OWNER_USER_ID");
  if (syncSecretOk(req.headers["x-sync-secret"])) {
    trigger = "secret";
    if (!uid) return json({ error: "owner_not_set" }, 409);
  } else if (req.headers["x-sync-secret"]) {
    throw new HttpError(401, "invalid_sync_secret");
  } else {
    const user = await requireUser(req);
    trigger = "manual";
    uid = uid || user.id;
  }
  try {
    const run = await runGithubSync(uid, trigger);
    return json({ ok: run.status !== "error", run }, run.status === "error" ? 502 : 200);
  } catch (e) {
    if (e instanceof AlreadyRunning) return json({ error: "already_running" }, 409);
    throw e;
  }
};
