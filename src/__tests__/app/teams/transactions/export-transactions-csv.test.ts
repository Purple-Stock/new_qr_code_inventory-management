import { describe, expect, it } from "vitest";
import { transactionsToCsv } from "@/app/teams/[id]/transactions/_utils/exportTransactionsCsv";
import type { TransactionWithDetails } from "@/app/teams/[id]/transactions/_types";

const HEADERS = {
  date: "data",
  type: "tipo",
  item: "item",
  quantity: "quantidade",
  notes: "notas",
};

const TYPE_LABELS = {
  stock_in: "Entrada",
  stock_out: "Saída",
  adjust: "Ajuste",
  move: "Mover",
  count: "Contar",
};

function makeTransaction(
  overrides: Partial<TransactionWithDetails> = {}
): TransactionWithDetails {
  return {
    id: 1,
    itemId: 10,
    teamId: 1,
    transactionType: "stock_out",
    quantity: 3,
    notes: "venda urna",
    userId: 1,
    sourceLocationId: null,
    destinationLocationId: 1,
    destinationKind: "location",
    destinationLabel: null,
    counterpartyTeamId: null,
    linkedTransactionId: null,
    transferGroupId: null,
    createdAt: "2026-12-02T14:30:00.000Z",
    updatedAt: "2026-12-02T14:30:00.000Z",
    item: { id: 10, name: "Urna Classic", sku: "U-1", barcode: "1" },
    user: { id: 1, email: "a@b.com" },
    sourceLocation: null,
    destinationLocation: { id: 1, name: "Main" },
    counterpartyTeam: null,
    ...overrides,
  };
}

describe("transactionsToCsv", () => {
  it("starts with the header data, tipo, item, quantidade, notas", () => {
    const csv = transactionsToCsv([], HEADERS, TYPE_LABELS);

    expect(csv.split("\n")[0]).toBe("data,tipo,item,quantidade,notas");
  });

  it("maps a stock_out row with ISO date, type label, item, quantity and notes", () => {
    const csv = transactionsToCsv([makeTransaction()], HEADERS, TYPE_LABELS);
    const [, row] = csv.split("\n");

    expect(row).toBe("2026-12-02T14:30:00.000Z,Saída,Urna Classic,3,venda urna");
  });

  it("escapes quotes and commas inside notes", () => {
    const csv = transactionsToCsv(
      [makeTransaction({ notes: 'venda, "urna"' })],
      HEADERS,
      TYPE_LABELS
    );
    const [, row] = csv.split("\n");

    expect(row).toBe('2026-12-02T14:30:00.000Z,Saída,Urna Classic,3,"venda, ""urna"""');
  });

  it("leaves notes empty when the transaction has no notes", () => {
    const csv = transactionsToCsv(
      [makeTransaction({ notes: null })],
      HEADERS,
      TYPE_LABELS
    );
    const [, row] = csv.split("\n");

    expect(row).toBe("2026-12-02T14:30:00.000Z,Saída,Urna Classic,3,");
  });

  it("leaves item empty when the transaction has no item name", () => {
    const csv = transactionsToCsv(
      [makeTransaction({ item: null })],
      HEADERS,
      TYPE_LABELS
    );
    const [, row] = csv.split("\n");

    expect(row).toBe("2026-12-02T14:30:00.000Z,Saída,,3,venda urna");
  });
});
