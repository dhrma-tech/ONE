// Desktop app (Tauri, apps/desktop) bridge. `window.oneDesktop` exists only inside the desktop
// window; everywhere else these helpers are no-ops and the UI explains what the app adds.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button, Card, Kbd, Textarea, toast } from "@/ui";
import { useFocus } from "@/modules/focus";

export interface DesktopStatus {
  version: string;
  url: string | null;
  vault: string | null;
  blocklist: string[];
  focus: boolean;
}

export interface DesktopBridge {
  status(): Promise<DesktopStatus>;
  pickFolder(): Promise<string | null>;
  /** `root` is ignored by the app: it only writes inside the folder picked in its own dialog. */
  writeFile(root: string, rel: string, content: string): Promise<void>;
  setBlocklist(items: string[]): Promise<string[]>;
  focus(label: string): Promise<void>;
  release(): Promise<void>;
  dismiss(minutes: number): Promise<void>;
}

export const desktop = (): DesktopBridge | undefined =>
  typeof window === "undefined" ? undefined : (window as unknown as { oneDesktop?: DesktopBridge }).oneDesktop;

/** X window titles end with " / X"; this keyword catches them without matching every "x". */
export const X_KEYWORD = " / x";

/**
 * One blocklist line → a window-title keyword. Domains shrink to their name
 * ("https://www.instagram.com/reels" → "instagram"), x.com/twitter.com → " / x".
 * Anything shorter than 3 characters is dropped (it would match everything).
 */
export function blockKeyword(line: string): string | null {
  const raw = line.trim().toLowerCase();
  if (!raw) return null;
  if (raw === "x" || raw === "/ x") return X_KEYWORD;
  const host = raw.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "");
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/.test(host)) {
    const labels = host.split("/")[0].split(".");
    const name = labels[labels.length - 2];
    if (name === "x" || name === "twitter") return X_KEYWORD;
    return name.length >= 3 ? name : null;
  }
  return raw.length >= 3 ? raw.slice(0, 60) : null;
}

/** Textarea (lines or commas) → unique keywords, max 40. */
export function parseBlocklist(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\n,]/)) {
    const k = blockKeyword(part);
    if (k && !out.includes(k)) out.push(k);
  }
  return out.slice(0, 40);
}

const showKeyword = (k: string) => (k === X_KEYWORD ? "x.com" : k);
const siteName = (k: string) => (k === X_KEYWORD ? "X" : k.charAt(0).toUpperCase() + k.slice(1));

// ---- nudge state (set by the desktop app through window.__oneNudge) ----
interface Nudge {
  site: string;
  label: string;
}
let nudge: Nudge | null = null;
const subs = new Set<() => void>();
const setNudge = (n: Nudge | null) => {
  nudge = n;
  subs.forEach((f) => f());
};
if (typeof window !== "undefined")
  (window as unknown as { __oneNudge?: (n: Nudge) => void }).__oneNudge = (n) =>
    setNudge({ site: String(n?.site ?? ""), label: String(n?.label ?? "") });

const useNudge = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => nudge,
  );

const WAIT_S = 10;

/** Full-screen "are you sure?" when a blocklisted window came to the front during focus. */
function NudgeOverlay() {
  const n = useNudge();
  const f = useFocus();
  const [wait, setWait] = useState(WAIT_S);
  useEffect(() => {
    if (!n) return;
    setWait(WAIT_S);
    const id = setInterval(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearInterval(id);
  }, [n]);
  if (!n) return null;
  const answer = (minutes: number) => {
    setNudge(null);
    void desktop()
      ?.dismiss(minutes)
      .catch(() => undefined);
  };
  const mins = f.running ? Math.max(0, Math.floor((Date.now() - f.startedAt) / 60000)) : 0;
  return createPortal(
    <div className="overlay nudge-overlay" data-section={f.section}>
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="nudge-title"
        aria-describedby="nudge-text"
      >
        <p className="micro accent">Focus · {n.label || f.label}</p>
        <h2 id="nudge-title" className="display" style={{ fontSize: 40, margin: "8px 0" }}>
          {siteName(n.site)}. Bold choice.
        </h2>
        <p id="nudge-text" className="muted text">
          You are {mins} min into this block. Close it and I will pretend I saw nothing.
        </p>
        <div className="row wrap" style={{ marginTop: 20 }}>
          <Button variant="primary" autoFocus onClick={() => answer(0)}>
            Close it. Back to work
          </Button>
          <Button variant="ghost" disabled={wait > 0} onClick={() => answer(5)}>
            {wait > 0 ? `I need it (${wait})` : "I need it: 5 min"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Mounted once in the shell: mirrors focus mode to the desktop app and shows its nudges. */
export function DesktopLink() {
  const f = useFocus();
  useEffect(() => {
    const d = desktop();
    if (!d) return;
    void (f.running ? d.focus(f.label) : d.release()).catch(() => undefined);
  }, [f.running, f.label]);
  return desktop() ? <NudgeOverlay /> : null;
}

/** Settings › Desktop. */
export function DesktopSettings() {
  const d = desktop();
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    if (!d) return;
    void d
      .status()
      .then((s) => {
        setSt(s);
        setText(s.blocklist.map(showKeyword).join("\n"));
      })
      .catch(() => undefined);
  }, [d]);

  if (!d)
    return (
      <div className="bento">
        <Card className="span-7" title="Desktop app" eyebrow="Windows, optional">
          <ul className="stack text small">
            <li>Obsidian mirror writes straight into the vault. No permission prompt each session.</li>
            <li>Focus nudge: during a focus block, Instagram and friends in front bring ONE back.</li>
            <li>
              Tray icon and <Kbd>Ctrl</Kbd> <Kbd>Alt</Kbd> <Kbd>O</Kbd> to open ONE from anywhere.
            </li>
          </ul>
          <p className="micro" style={{ marginTop: 12 }}>
            Install: download the .msi from the repo&apos;s Desktop workflow, or build it (README › Desktop).
          </p>
        </Card>
      </div>
    );

  return (
    <div className="bento">
      <Card className="span-5" title="This app" eyebrow={st ? `ONE desktop ${st.version}` : "Loading…"}>
        <ul className="stack small">
          <li>Source: {st?.url ? <span className="num break">{st.url}</span> : "bundled build (local mode)"}</li>
          <li>
            Vault:{" "}
            {st?.vault ? (
              <span className="num break">{st.vault}</span>
            ) : (
              "not picked yet (Integrations › Obsidian mirror)"
            )}
          </li>
          <li>
            Open from anywhere: <Kbd>Ctrl</Kbd> <Kbd>Alt</Kbd> <Kbd>O</Kbd>. Closing the window keeps it in the tray.
          </li>
        </ul>
      </Card>
      <Card
        className="span-7"
        title="Focus nudge"
        eyebrow="Only during a focus block. Reads window titles, never touches your network."
      >
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const saved = await d.setBlocklist(parseBlocklist(text));
              setText(saved.map(showKeyword).join("\n"));
              toast.ok(`${saved.length} on the list.`);
            } catch (err) {
              toast.err(String((err as Error).message ?? err));
            }
          }}
        >
          <Textarea
            label="Blocklist (one per line: a site or a word from its window title)"
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="row">
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
