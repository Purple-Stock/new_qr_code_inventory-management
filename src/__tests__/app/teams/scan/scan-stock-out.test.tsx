// @vitest-environment jsdom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { ScanPageClient } from "@/app/teams/[id]/scan/_components/ScanPageClient";
import { fetchApiResult } from "@/lib/api-client";
import { createStockOutAction } from "@/app/teams/[id]/stock-out/_actions/createStockTransaction";

const toastSpy = vi.fn();

vi.mock("@/lib/api-client", () => ({
  fetchApiResult: vi.fn(),
}));

vi.mock("@/components/ui/use-toast-simple", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/components/shared/TeamLayout", () => ({
  TeamLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/BarcodeScannerModal", () => ({
  BarcodeScannerModal: () => null,
}));

vi.mock("@/app/teams/[id]/stock-out/_actions/createStockTransaction", () => ({
  createStockOutAction: vi.fn(),
}));

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({
    t: {
      common: {
        loading: "Loading",
        error: "Error",
        actions: "Actions",
        close: "Close",
        page: "Página",
        of: "de",
        next: "Próximo",
        back: "Voltar",
        sortAscending: "crescente",
        sortDescending: "decrescente",
      },
      scan: {
        title: "Scan",
        subtitle: "Scan subtitle",
        openScanner: "Open scanner",
        manualLookupHint: "Type a code",
        codePlaceholder: "Enter code",
        lookupButton: "Lookup",
        noItemWithCode: "No item with code",
        itemNotFound: "Item not found",
        itemFound: "Item found",
        openingSummary: "Opening summary",
        multipleItemsFound: "Multiple items found",
        selectItemFromList: "Select item",
        lookupError: "Lookup error",
        codeRequired: "Code required",
        resultsTitle: "Results",
        noMultipleResults: "No multiple results",
        resultsEmptyHint: "No results yet",
        openSummary: "Open summary",
        summaryTitle: "Summary",
        noPhoto: "No photo",
        confirmStockOut: "Confirm stock-out",
        quantityToRemove: "Quantity",
        stockOutSuccess: "Stock-out recorded",
        stockOutEmpty: "No stock to remove",
        quantityExceedsStock: "Quantity exceeds stock",
      },
      items: {
        item: "Item",
        sku: "SKU",
        stock: "Stock",
        unnamedItem: "Unnamed",
      },
      locations: {
        title: "Location",
      },
      reports: {
        noLocation: "No location",
      },
      labels: {
        barcode: "Barcode",
      },
      itemForm: {
        customFieldsTitle: "Custom fields",
      },
    },
  }),
}));

const mockedFetchApiResult = vi.mocked(fetchApiResult);
const mockedCreateStockOutAction = vi.mocked(createStockOutAction);

const baseTeam = {
  id: 10,
  name: "Team A",
  itemCustomFieldSchema: [],
} as any;

const lookupItem = {
  id: 1,
  name: "Item A",
  sku: "A-1",
  barcode: "ABC",
  currentStock: 5,
  locationId: 4,
  locationName: "Main",
  photoData: null,
  customFields: null,
};

async function renderLookedUp(
  qrOnly: boolean,
  item: typeof lookupItem = lookupItem
) {
  mockedFetchApiResult.mockResolvedValueOnce({
    ok: true,
    data: { items: [item] },
  } as any);

  render(
    <ScanPageClient
      team={baseTeam}
      initialItems={[]}
      preferServerLookup={true}
      qrOnly={qrOnly}
    />
  );

  fireEvent.change(screen.getByPlaceholderText("Enter code"), {
    target: { value: "ABC" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

  expect(await screen.findByText("Opening summary")).toBeInTheDocument();
  expect(await screen.findByText(item.name)).toBeInTheDocument();
}

describe("ScanPageClient QR-only stock-out", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCreateStockOutAction.mockResolvedValue({
      success: true,
      transaction: { id: 99 },
    } as any);
  });

  it("shows a quantity stepper and confirms stock-out for qrOnly members", async () => {
    await renderLookedUp(true);

    expect(screen.getByDisplayValue("1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decrement" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Increment" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm stock-out" }));

    await waitFor(() => {
      expect(mockedCreateStockOutAction).toHaveBeenCalledWith(10, {
        itemId: 1,
        quantity: 1,
        locationId: 4,
        notes: null,
      });
    });

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({ description: "Stock-out recorded" })
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("Item A")).not.toBeInTheDocument();
    });
  });

  it("disables increment at current stock and never allows quantity 0", async () => {
    await renderLookedUp(true);

    const decrement = screen.getByRole("button", { name: "Decrement" });
    const increment = screen.getByRole("button", { name: "Increment" });

    expect(screen.getByDisplayValue("1")).toBeInTheDocument();
    expect(decrement).toBeDisabled();

    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(increment);
    }

    expect(screen.getByDisplayValue("5")).toBeInTheDocument();
    expect(increment).toBeDisabled();
    expect(decrement).toBeEnabled();
  });

  it("hides confirm and stepper when qrOnly is false", async () => {
    await renderLookedUp(false);

    expect(screen.queryByRole("button", { name: "Confirm stock-out" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decrement" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Increment" })).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("1")).not.toBeInTheDocument();
  });

  it("shows empty stock message and disables confirm when stock is 0", async () => {
    await renderLookedUp(true, { ...lookupItem, name: "Empty", currentStock: 0 });

    expect(screen.getByText("No stock to remove")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm stock-out" })).toBeDisabled();
  });

  it("keeps the summary and toasts when stock-out fails", async () => {
    mockedCreateStockOutAction.mockResolvedValueOnce({
      success: false,
      error: "Cannot stock out",
    } as any);
    await renderLookedUp(true);

    fireEvent.click(screen.getByRole("button", { name: "Confirm stock-out" }));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          description: "Cannot stock out",
        })
      );
    });
    expect(screen.getByText("Item A")).toBeInTheDocument();
  });
});
