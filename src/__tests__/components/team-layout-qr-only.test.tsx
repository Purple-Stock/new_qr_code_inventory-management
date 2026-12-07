// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { TeamAccessProvider } from "@/components/shared/TeamAccessProvider";
import { TeamLayout } from "@/components/shared/TeamLayout";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/api-client", () => ({
  fetchApiResult: vi.fn(),
}));

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({
    language: "pt-BR",
    setLanguage: vi.fn(),
    t: {
      menu: {
        itemList: "Lista de Itens",
        locations: "Localizações",
        stockIn: "Entrada de Estoque",
        stockOut: "Saída de Estoque",
        adjust: "Ajustar",
        move: "Mover",
        transactions: "Transações",
        scan: "Consulta por QR",
        stockByLocation: "Estoque por Localização",
        labels: "Etiquetas",
        reports: "Relatórios",
        settings: "Configurações",
      },
      common: {
        signOut: "Sair",
        signOutShort: "Sair",
        changeTeam: "Trocar Time",
      },
    },
  }),
}));

const team = { id: 7, name: "Acme" };

function renderLayout(qrOnly?: boolean) {
  return render(
    <TeamLayout team={team} qrOnly={qrOnly}>
      <div>conteúdo</div>
    </TeamLayout>
  );
}

describe("TeamLayout qrOnly nav", () => {
  it("hides stock-in and items when qrOnly is true and keeps scan", () => {
    renderLayout(true);

    expect(
      screen.queryAllByRole("link", { name: "Entrada de Estoque" })
    ).toHaveLength(0);
    expect(
      screen.queryAllByRole("link", { name: "Lista de Itens" })
    ).toHaveLength(0);

    const scanLinks = screen.getAllByRole("link", { name: "Consulta por QR" });
    expect(scanLinks.length).toBeGreaterThan(0);
    for (const link of scanLinks) {
      expect(link).toHaveAttribute("href", "/teams/7/scan");
    }
  });

  it("shows stock-in when qrOnly is false", () => {
    renderLayout(false);

    expect(
      screen.getAllByRole("link", { name: "Entrada de Estoque" }).length
    ).toBeGreaterThan(0);
  });

  it("shows stock-in when qrOnly is omitted", () => {
    render(
      <TeamLayout team={team}>
        <div>conteúdo</div>
      </TeamLayout>
    );

    expect(
      screen.getAllByRole("link", { name: "Entrada de Estoque" }).length
    ).toBeGreaterThan(0);
  });

  it("hides stock-in when qrOnly comes from TeamAccessProvider", () => {
    render(
      <TeamAccessProvider
        value={{
          qrOnly: true,
          permissions: ["stock:out"],
          role: "custom",
          teamId: 7,
        }}
      >
        <TeamLayout team={team}>
          <div>conteúdo</div>
        </TeamLayout>
      </TeamAccessProvider>
    );

    expect(
      screen.queryAllByRole("link", { name: "Entrada de Estoque" })
    ).toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Consulta por QR" }).length
    ).toBeGreaterThan(0);
  });
});
