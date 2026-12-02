// @vitest-environment jsdom

import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { TransactionsPageClient } from "@/app/teams/[id]/transactions/_components/TransactionsPageClient";
import type { TransactionWithDetails } from "@/app/teams/[id]/transactions/_types";
import { downloadCsv } from "@/app/teams/[id]/transactions/_utils/exportTransactionsCsv";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/components/shared/TeamLayout", () => ({
  TeamLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/TutorialTour", () => ({
  TutorialTour: () => null,
}));

const toastSpy = vi.fn();

vi.mock("@/components/ui/use-toast-simple", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/app/teams/[id]/transactions/_components/TransactionsList", () => ({
  TransactionsList: ({ transactions }: { transactions: TransactionWithDetails[] }) => (
    <ul>
      {transactions.map((transaction) => (
        <li key={transaction.id}>{transaction.item?.name}</li>
      ))}
    </ul>
  ),
}));

vi.mock("@/app/teams/[id]/transactions/_utils/exportTransactionsCsv", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/app/teams/[id]/transactions/_utils/exportTransactionsCsv")>();
  return {
    ...actual,
    downloadCsv: vi.fn(),
  };
});

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({
    language: "pt-BR",
    t: {
      common: {
        tutorial: "Tutorial",
        back: "Voltar",
        page: "Página",
        of: "de",
        next: "Próximo",
      },
      transactions: {
        title: "Transações",
        subtitle: "Histórico",
        searchPlaceholder: "Buscar",
        stockIn: "Entrada",
        stockOut: "Saída",
        adjust: "Ajuste",
        move: "Mover",
        count: "Contar",
        date: "data",
        type: "tipo",
        item: "item",
        quantity: "quantidade",
        notes: "notas",
        counterpartyTeamFilter: "Time",
        allCounterpartyTeams: "Todos",
        interTeamOnly: "Só entre times",
        exportCsv: "Exportar CSV",
        exportCsvShort: "Exportar",
        exportNoTransactions: "Nenhuma transação para exportar",
        exportSuccess: "CSV exportado com sucesso",
        tourTutorialTitle: "T",
        tourTutorialDesc: "T",
        tourSearchTitle: "T",
        tourSearchDesc: "T",
        tourQuickActionTitle: "T",
        tourQuickActionDesc: "T",
        tourListTitle: "T",
        tourListDesc: "T",
        tourSidebarTitle: "T",
        tourSidebarDesc: "T",
      },
    },
  }),
}));

function makeTransaction(id: number, name: string): TransactionWithDetails {
  return {
    id,
    itemId: id,
    teamId: 1,
    transactionType: "stock_out",
    quantity: id,
    notes: `nota ${id}`,
    userId: 1,
    sourceLocationId: null,
    destinationLocationId: 1,
    destinationKind: "location",
    destinationLabel: null,
    counterpartyTeamId: null,
    linkedTransactionId: null,
    transferGroupId: null,
    createdAt: `2026-12-02T14:00:00.00${id}Z`,
    updatedAt: `2026-12-02T14:00:00.00${id}Z`,
    item: { id, name, sku: `S-${id}`, barcode: `${id}` },
    user: { id: 1, email: "a@b.com" },
    sourceLocation: null,
    destinationLocation: { id: 1, name: "Main" },
    counterpartyTeam: null,
  };
}

describe("TransactionsPageClient export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows an Exportar CSV button", () => {
    render(
      <TransactionsPageClient
        transactions={[makeTransaction(1, "Urna Classic")]}
        team={{ id: 1, name: "URNAS" }}
        counterpartyTeamOptions={[]}
        canDeleteTransactions={false}
      />
    );

    expect(screen.getByRole("button", { name: /Exportar CSV/ })).toBeInTheDocument();
  });

  it("downloads a CSV of every loaded transaction, not only the current page", () => {
    const transactions = Array.from({ length: 12 }, (_, index) =>
      makeTransaction(index + 1, `Item ${index + 1}`)
    );

    render(
      <TransactionsPageClient
        transactions={transactions}
        team={{ id: 1, name: "URNAS" }}
        counterpartyTeamOptions={[]}
        canDeleteTransactions={false}
      />
    );

    expect(screen.queryByText("Item 11")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Exportar CSV/ }));

    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [csv, filename] = vi.mocked(downloadCsv).mock.calls[0];
    expect(csv.split("\n")[0]).toBe("data,tipo,item,quantidade,notas");
    expect(csv).toContain("Item 1");
    expect(csv).toContain("Item 11");
    expect(csv).toContain("Item 12");
    expect(csv).toContain("Saída");
    expect(filename).toMatch(/^transactions-urnas-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "success",
      title: "CSV exportado com sucesso",
      description: "",
    });
  });

  it("toasts and skips download when there are no transactions", () => {
    render(
      <TransactionsPageClient
        transactions={[]}
        team={{ id: 1, name: "URNAS" }}
        counterpartyTeamOptions={[]}
        canDeleteTransactions={false}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Exportar CSV/ }));

    expect(downloadCsv).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "destructive",
      title: "Nenhuma transação para exportar",
      description: "",
    });
  });
});
