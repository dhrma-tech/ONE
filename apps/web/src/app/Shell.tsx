import { Suspense, useEffect, type CSSProperties, type ReactNode } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { AREAS, areaOf } from "@/lib/sections";
import { SCOPE, inScope } from "@/scope";
import { Icon, IconButton, Toaster } from "@/ui";
import { ui, useUI } from "@/data/ui";
import { FocusBar } from "@/modules/focus";
import { DesktopLink } from "@/modules/desktop";
import { NotificationListener } from "@/modules/notifications";
import { CommandPalette, HelpSheet } from "@/modules/palette";
import { MusicCorner } from "@/modules/music";

function NavItem({ a, cls, children }: { a: (typeof AREAS)[number]; cls: string; children: ReactNode }) {
  const loc = useLocation();
  const current = areaOf(loc.pathname) === a.id;
  const style = { "--item-accent": `var(--accent-${a.id})` } as CSSProperties;
  if (!inScope(a.path))
    return (
      <a
        href={a.path}
        target="_blank"
        rel="noreferrer"
        className={cls}
        style={style}
        aria-label={`${a.label} (opens ONE)`}
      >
        {children}
      </a>
    );
  return (
    <Link to={a.path} className={cls} style={style} aria-current={current ? "page" : undefined} aria-label={a.label}>
      {children}
    </Link>
  );
}

function visibleAreas() {
  if (SCOPE === "master") return AREAS;
  return AREAS.filter((a) => a.id === SCOPE || a.id === "settings");
}

/** Position + colour of the gliding highlight behind the current nav item. */
function useGlider(areas = visibleAreas()): CSSProperties & { "data-idx": number } {
  const loc = useLocation();
  const id = areaOf(loc.pathname);
  const idx = areas.findIndex((a) => a.id === id);
  const accent = id === "home" || id === "settings" ? "var(--foreground)" : `var(--accent-${id})`;
  return {
    "--glide-idx": Math.max(idx, 0),
    "--glide-n": areas.length,
    "--glide-accent": accent,
    "data-idx": idx,
  } as never;
}

function RailItem({ a }: { a: (typeof AREAS)[number] }) {
  return (
    <NavItem a={a} cls="rail-item">
      <Icon name={a.icon} size={20} />
      <span className="rail-tip">
        {a.label} <kbd>g</kbd>
        <kbd>{a.key}</kbd>
      </span>
    </NavItem>
  );
}

/**
 * Desktop rail in two floating parts: sections on top; Settings and tools at the bottom.
 * With a mouse, each part stays tucked away until the cursor reaches its strip at the left edge
 * (or keyboard focus enters it). Touch screens keep both parts out.
 */
export function Rail() {
  const { theme } = useUI();
  const loc = useLocation();
  const areas = visibleAreas();
  // The logo is Home, so Home and Settings are not in the section list.
  const sections = areas.filter((a) => a.id !== "settings" && a.id !== "home");
  const settings = areas.find((a) => a.id === "settings");
  const { "data-idx": idx, ...glide } = useGlider(sections);
  const homePath = SCOPE === "master" ? "/" : `/${SCOPE}`;
  const onHome = SCOPE === "master" && areaOf(loc.pathname) === "home";
  return (
    <aside className="rail" aria-label="Main">
      <div className="rail-zone">
        <div className="rail-part">
          <Link to={homePath} className="rail-logo" aria-current={onHome ? "page" : undefined} title="Home (g h)">
            <span aria-hidden>1</span>
            <span className="sr-only">ONE home</span>
          </Link>
          <nav className="rail-nav" style={glide} data-idx={idx} aria-label="Sections">
            <span className="glider" aria-hidden />
            {sections.map((a) => (
              <RailItem key={a.id} a={a} />
            ))}
          </nav>
        </div>
      </div>
      <div className="rail-zone">
        <div className="rail-part rail-foot">
          {settings ? <RailItem a={settings} /> : null}
          <IconButton icon="search" label="Command palette (Ctrl+K)" onClick={() => ui.set({ paletteOpen: true })} />
          <IconButton icon="music" label="Music corner" onClick={() => ui.set({ musicOpen: !ui.get().musicOpen })} />
          <IconButton
            icon={theme === "dark" ? "sun" : "moon"}
            label="Toggle theme (d)"
            onClick={() => ui.toggleTheme()}
          />
        </div>
      </div>
    </aside>
  );
}

export function Dock() {
  const { "data-idx": idx, ...glide } = useGlider();
  return (
    <nav className="dock" aria-label="Main" style={glide} data-idx={idx}>
      <span className="glider" aria-hidden />
      {visibleAreas().map((a) => (
        <NavItem key={a.id} a={a} cls="dock-item">
          <Icon name={a.icon} size={20} />
          <span>{a.label}</span>
        </NavItem>
      ))}
    </nav>
  );
}

export function PageFallback() {
  return (
    <div className="stack" aria-busy="true" style={{ padding: 24, minHeight: "100vh" }}>
      <span className="micro">Loading…</span>
    </div>
  );
}

/** App layout: rail (desktop/tablet) or dock (phone), full-width content up to 1440px. */
/** html.is-scrolling while any element scrolls (scrollbars light up), cleared 700 ms after the last scroll. */
function useScrollState() {
  useEffect(() => {
    const root = document.documentElement;
    let t: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      if (!root.classList.contains("is-scrolling")) root.classList.add("is-scrolling");
      clearTimeout(t);
      t = setTimeout(() => root.classList.remove("is-scrolling"), 700);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      clearTimeout(t);
    };
  }, []);
}

export function Shell({ children }: { children?: ReactNode }) {
  const loc = useLocation();
  const area = areaOf(loc.pathname);
  useScrollState();
  // Section on <html> so page-level scrollbars take the section colour.
  useEffect(() => {
    document.documentElement.dataset.area = area;
  }, [area]);
  return (
    <div className="shell" data-section={area}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Rail />
      <main id="main" className="shell-main" tabIndex={-1}>
        <div className="shell-inner page-enter" key={area}>
          <FocusBar />
          <Suspense fallback={<PageFallback />}>{children ?? <Outlet />}</Suspense>
        </div>
      </main>
      <Dock />
      <CommandPalette />
      <HelpSheet />
      <MusicCorner />
      <DesktopLink />
      <NotificationListener />
      <Toaster />
    </div>
  );
}
