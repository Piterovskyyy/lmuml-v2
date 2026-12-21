import { chooseOption } from "@/test/choose-option";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { CareerSeasonPerformance } from "../api/player-career";
import { PlayerCareerSeasonPerformance } from "./PlayerCareerSeasonPerformance";

const chart = vi.hoisted(() => ({ create: vi.fn(), destroy: vi.fn() }));
vi.mock("chart.js", () => ({
  Chart: class {
    static register() {}
    destroy = chart.destroy;
    constructor(canvas: HTMLCanvasElement, config: unknown) {
      chart.create(canvas, config);
    }
  },
  BarController: {},
  BarElement: {},
  CategoryScale: {},
  LinearScale: {},
  Tooltip: {},
}));

const competitionName = "Liga Mistrzów";
const firstClub = { id: 8, name: "Klub Zachód", logoUrl: null };
const secondClub = { id: 9, name: "Klub Wschód", logoUrl: null };

it("compares seasons without merging transfers or replacing missing numbers with zero", async () => {
  const data: CareerSeasonPerformance = {
    competitionName,
    items: [
      { year: 2024, team: firstClub, appearances: 1, goals: 0, assists: null, minutes: 25 },
      { year: 2024, team: secondClub, appearances: 6, goals: 4, assists: 2, minutes: 522 },
      { year: 2023, team: firstClub, appearances: 3, goals: 3, assists: null, minutes: 206 },
    ],
  };
  render(<PlayerCareerSeasonPerformance data={data} />);

  const region = within(screen.getByRole("region", { name: "Statystyki sezon po sezonie" }));
  expect(region.getByText(competitionName)).toBeVisible();
  const rows = within(
    region.getByRole("list", { name: "Wyniki według sezonów i klubów" }),
  ).getAllByRole("listitem");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent("Klub Zachód2024");
  expect(rows[1]).toHaveTextContent("Klub Wschód2024");
  expect(within(rows[0]).getByText("0")).toBeVisible();
  expect(within(rows[0]).getByText("brak danych")).toBeInTheDocument();

  const picker = region.getByRole("combobox", { name: "Pokaż na wykresie" });
  expect(picker).toHaveValue("goals");
  fireEvent.keyDown(picker, { key: "ArrowDown" });
  expect(screen.queryByRole("option", { name: "Asysty" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  await waitFor(() => {
    expect(chart.create).toHaveBeenLastCalledWith(
      expect.any(HTMLCanvasElement),
      expect.objectContaining({
        data: expect.objectContaining({
          labels: ["2023", "2024", "2024"],
          datasets: [expect.objectContaining({ data: [3, 4, 0] })],
        }),
      }),
    );
  });
  chooseOption(picker, /minut/i);
  await waitFor(() => {
    expect(chart.destroy).toHaveBeenCalledOnce();
    expect(chart.create).toHaveBeenLastCalledWith(
      expect.any(HTMLCanvasElement),
      expect.objectContaining({
        data: expect.objectContaining({
          datasets: [expect.objectContaining({ data: [206, 522, 25] })],
        }),
      }),
    );
  });
});
