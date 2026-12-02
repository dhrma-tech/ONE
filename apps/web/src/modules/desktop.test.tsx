import { act, fireEvent, render, screen } from "@testing-library/react";
import { DesktopLink, X_KEYWORD, blockKeyword, parseBlocklist, type DesktopBridge } from "./desktop";
import { focus } from "./focus";
import { isOtpCode } from "@/pages/Login";

describe("desktop blocklist", () => {
  it("turns sites into window-title keywords", () => {
    expect(blockKeyword("https://www.instagram.com/reels")).toBe("instagram");
    expect(blockKeyword("m.youtube.com")).toBe("youtube");
    expect(blockKeyword("x.com")).toBe(X_KEYWORD);
    expect(blockKeyword("twitter.com")).toBe(X_KEYWORD);
    expect(blockKeyword("/ X")).toBe(X_KEYWORD);
    expect(blockKeyword("  Reddit ")).toBe("reddit");
    expect(blockKeyword("ab")).toBeNull();
    expect(blockKeyword("")).toBeNull();
  });

  it("parses lines and commas, dedupes, caps at 40", () => {
    expect(parseBlocklist("instagram.com\nInstagram, reddit\n\nx.com")).toEqual(["instagram", "reddit", X_KEYWORD]);
    expect(parseBlocklist(Array.from({ length: 60 }, (_, i) => `site${i}`).join("\n"))).toHaveLength(40);
  });
});

describe("login code", () => {
  it("accepts 6 to 10 digits only", () => {
    expect(isOtpCode("123456")).toBe(true);
    expect(isOtpCode("1234567890")).toBe(true);
    expect(isOtpCode("12345")).toBe(false);
    expect(isOtpCode("12345a")).toBe(false);
  });
});

describe("desktop link", () => {
  const bridge = (): DesktopBridge & Record<string, ReturnType<typeof vi.fn>> => ({
    status: vi.fn().mockResolvedValue({ version: "0.1.0", url: null, vault: null, blocklist: [], focus: false }),
    pickFolder: vi.fn().mockResolvedValue(null),
    writeFile: vi.fn().mockResolvedValue(undefined),
    setBlocklist: vi.fn().mockResolvedValue([]),
    focus: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
    dismiss: vi.fn().mockResolvedValue(undefined),
  });
  const w = window as unknown as { oneDesktop?: DesktopBridge; __oneNudge?: (n: unknown) => void };

  afterEach(() => {
    act(() => focus.cancel());
    delete w.oneDesktop;
  });

  it("renders nothing in a browser", () => {
    const { container } = render(<DesktopLink />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mirrors focus mode and answers a nudge", () => {
    const d = bridge();
    w.oneDesktop = d;
    render(<DesktopLink />);
    expect(d.release).toHaveBeenCalled();
    act(() => focus.start({ label: "python block 1" }));
    expect(d.focus).toHaveBeenCalledWith("python block 1");

    act(() => w.__oneNudge?.({ site: "instagram", label: "python block 1" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText(/Instagram\. Bold choice\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /I need it/ })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Close it/ }));
    expect(d.dismiss).toHaveBeenCalledWith(0);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    act(() => focus.cancel());
    expect(d.release).toHaveBeenCalledTimes(2);
  });
});
