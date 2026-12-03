import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Checklist, ContributionGrid, StatCard, PillButton, Pager, RouteTabs } from "./index";
import { addDays, today } from "@/lib/dates";

describe("ContributionGrid", () => {
  it("renders 53x7 cells with accessible labels and counts active days", () => {
    const days = [
      { date: today(), level: 4 as const, note: "4 sections done" },
      { date: addDays(today(), -1), level: 2 as const },
    ];
    render(<ContributionGrid days={days} label="Master" />);
    expect(screen.getByRole("img", { name: "Master: 2 active days in the last 53 weeks" })).toBeInTheDocument();
    expect(document.querySelectorAll(".cg-cell")).toHaveLength(53 * 7);
    expect(document.querySelector(".cg-cell.today")).toHaveClass("l4");
    expect(screen.getByText(/4 sections done/)).toBeInTheDocument(); // screen-reader list of the last 7 days
  });
});

describe("StatCard", () => {
  it("exposes the real value to assistive tech and shows a dash when empty", () => {
    render(
      <>
        <StatCard label="Weight" value={51.2} unit="kg" decimals={1} />
        <StatCard label="Rapid" value={null} />
      </>,
    );
    expect(screen.getByLabelText("Weight: 51.2 kg")).toBeInTheDocument();
    expect(screen.getByLabelText("Rapid: no data")).toHaveTextContent("—");
  });
});

describe("Checklist", () => {
  it("toggles items", () => {
    const onToggle = vi.fn();
    render(<Checklist items={[{ id: "a", label: "Block 1", done: false }]} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Block 1" }));
    expect(onToggle).toHaveBeenCalledWith("a", true);
  });
});

describe("PillButton and Pager", () => {
  it("renders a link pill and a finite pager", () => {
    const onPage = vi.fn();
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <PillButton to="/career">Show all</PillButton>
        <Pager page={0} pages={3} onPage={onPage} total={50} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /show all/i })).toHaveAttribute("href", "/career");
    expect(screen.getByRole("button", { name: /prev/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(onPage).toHaveBeenCalledWith(1);
  });
});

describe("RouteTabs", () => {
  it("opens a tab without scrolling the banner away", async () => {
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    render(
      <MemoryRouter initialEntries={["/career/path"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <RouteTabs
          base="/career"
          label="Career sections"
          tabs={[
            { id: "path", label: "Path" },
            { id: "library", label: "Library" },
          ]}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Library" }));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(screen.getByRole("link", { name: "Library" })).toHaveAttribute("aria-current", "page");
    expect(scroll).not.toHaveBeenCalled();
    scroll.mockRestore();
  });
});
