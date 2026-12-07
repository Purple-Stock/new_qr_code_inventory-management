// @vitest-environment jsdom

import { describe, expect, it, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  QrOnlyRedirect,
  TeamAccessProvider,
} from "@/components/shared/TeamAccessProvider";

const navigationState = vi.hoisted(() => ({
  pathname: "/teams/7/items",
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
  useRouter: () => ({ replace: navigationState.replace }),
}));

const SECRET_PAGE = "secret page";

function renderGate(qrOnly: boolean) {
  return render(
    <TeamAccessProvider
      value={{
        qrOnly,
        permissions: [],
        role: "custom",
        teamId: 7,
      }}
    >
      <QrOnlyRedirect>{SECRET_PAGE}</QrOnlyRedirect>
    </TeamAccessProvider>
  );
}

describe("QrOnlyRedirect", () => {
  beforeEach(() => {
    navigationState.replace.mockReset();
    navigationState.pathname = "/teams/7/items";
  });

  it("redirects qr-only members away from non-scan pages and does not paint children", () => {
    navigationState.pathname = "/teams/7/items";
    renderGate(true);
    expect(navigationState.replace).toHaveBeenCalledWith("/teams/7/scan");
    expect(screen.queryByText(SECRET_PAGE)).not.toBeInTheDocument();
  });

  it("does not redirect when already on scan and shows children", () => {
    navigationState.pathname = "/teams/7/scan";
    renderGate(true);
    expect(navigationState.replace).not.toHaveBeenCalled();
    expect(screen.getByText(SECRET_PAGE)).toBeInTheDocument();
  });

  it("does not redirect when qrOnly is false and shows children", () => {
    navigationState.pathname = "/teams/7/items";
    renderGate(false);
    expect(navigationState.replace).not.toHaveBeenCalled();
    expect(screen.getByText(SECRET_PAGE)).toBeInTheDocument();
  });

  it("does not redirect qr-only members away from team settings", () => {
    navigationState.pathname = "/teams/7/settings";
    renderGate(true);
    expect(navigationState.replace).not.toHaveBeenCalled();
    expect(screen.getByText(SECRET_PAGE)).toBeInTheDocument();
  });

  it("does not treat a nested path that ends with /scan as the scan page", () => {
    navigationState.pathname = "/teams/7/labels/scan";
    renderGate(true);
    expect(navigationState.replace).toHaveBeenCalledWith("/teams/7/scan");
    expect(screen.queryByText(SECRET_PAGE)).not.toBeInTheDocument();
  });

  it("renders children and does not redirect when the provider is missing", () => {
    render(<QrOnlyRedirect>{SECRET_PAGE}</QrOnlyRedirect>);
    expect(navigationState.replace).not.toHaveBeenCalled();
    expect(screen.getByText(SECRET_PAGE)).toBeInTheDocument();
  });
});
