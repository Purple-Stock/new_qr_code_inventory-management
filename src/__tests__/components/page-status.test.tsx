// @vitest-environment jsdom

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { LoadingSpinner, PageLoading } from "@/components/shared/PageStatus";

describe("LoadingSpinner", () => {
  it("applies animate-spin to the ring", () => {
    const { container } = render(<LoadingSpinner />);
    expect(container.querySelector(".rounded-full")).toHaveClass("animate-spin");
  });
});

describe("PageLoading", () => {
  it("spins the loading ring", () => {
    const { container } = render(<PageLoading label="Carregando itens" />);

    expect(screen.getByText("Carregando itens")).toBeInTheDocument();
    const ring = container.querySelector(".rounded-full");
    expect(ring).not.toBeNull();
    expect(ring).toHaveClass("animate-spin");
  });
});
