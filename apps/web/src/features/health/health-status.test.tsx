import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HealthStatus } from "./health-status";

vi.mock("@act/api-client", () => ({
  getHealth: vi.fn(),
}));

import { getHealth } from "@act/api-client";

function renderStatus(): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <HealthStatus />
    </QueryClientProvider>,
  );
}

describe("HealthStatus", () => {
  beforeEach(() => {
    vi.mocked(getHealth).mockReset();
  });

  it("shows an up database in Bangkok time", async () => {
    vi.mocked(getHealth).mockResolvedValue({
      status: "ok",
      database: "up",
      timestamp: "2026-12-01T02:30:00.000Z",
    });
    renderStatus();
    expect(await screen.findByText("Database up")).toBeTruthy();
    expect(screen.getByText("2026-12-01 09:30")).toBeTruthy();
    expect(screen.getByText("Bangkok time")).toBeTruthy();
  });

  it("shows database down", async () => {
    vi.mocked(getHealth).mockResolvedValue({
      status: "error",
      database: "down",
      timestamp: "2026-12-01T02:30:00.000Z",
    });
    renderStatus();
    expect(await screen.findByText("Database down")).toBeTruthy();
  });

  it("shows API unavailable when the request fails", async () => {
    vi.mocked(getHealth).mockRejectedValue(new Error("network"));
    renderStatus();
    expect(await screen.findByText("API unavailable")).toBeTruthy();
  });

  it("leaves the time blank when the timestamp cannot be formatted", async () => {
    vi.mocked(getHealth).mockResolvedValue({
      status: "ok",
      database: "up",
      timestamp: "not-a-date",
    });
    renderStatus();
    expect(await screen.findByText("Database up")).toBeTruthy();
    expect(screen.queryByText("2026-12-01 09:30")).toBeNull();
  });
});
