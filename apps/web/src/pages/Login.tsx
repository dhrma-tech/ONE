import { useState } from "react";
import { Banner, Button, Input, SectionFrame, Switch } from "@/ui";
import { auth } from "@/data/supabase";

/** Valid one-time code: Supabase sends 6 digits by default (configurable up to 10). */
export const isOtpCode = (s: string) => /^\d{6,10}$/.test(s);

/**
 * Magic-link login (single user). Shown only when Supabase is configured and there is no session.
 * The same email carries a code: the link opens in the default browser, so the desktop app and
 * iPhone home-screen apps (separate storage) sign in by typing the code instead.
 */
export default function Login() {
  const [email, setEmail] = useState("");
  const [first, setFirst] = useState(false);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="page" style={{ maxWidth: 560, margin: "6vh auto" }} data-section="home">
      <Banner scene="home" label="ONE" />
      <SectionFrame>
        <h1 className="page-title">
          Lock in<span className="dot">.</span>
        </h1>
        <p className="muted text" style={{ margin: "8px 0 20px" }}>
          One user. One link. No password to forget.
        </p>
        {sent ? (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr(await auth.verifyCode(email.trim(), code.trim()));
              setBusy(false);
            }}
          >
            <p className="notice">Sent. Click the link here, or type the code from the same email.</p>
            <Input
              label="Code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
            <div className="row wrap">
              <Button type="submit" variant="primary" disabled={busy || !isOtpCode(code)}>
                Sign in with code
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setSent(false);
                  setCode("");
                  setErr(null);
                }}
              >
                Different email
              </Button>
            </div>
            {err ? <p className="danger small">{err}</p> : null}
          </form>
        ) : (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const error = await auth.signIn(email.trim(), first);
              setErr(error);
              setBusy(false);
              if (!error) setSent(true);
            }}
          >
            <Input
              label="Email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Switch
              checked={first}
              onChange={setFirst}
              label="First login on a new Supabase project (creates the account)"
            />
            <Button type="submit" variant="primary" disabled={busy || !email}>
              Send magic link
            </Button>
            {err ? <p className="danger small">{err}</p> : null}
          </form>
        )}
      </SectionFrame>
    </div>
  );
}
