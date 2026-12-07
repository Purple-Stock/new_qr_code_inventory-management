// @vitest-environment jsdom

import { describe, expect, it, beforeEach, vi } from "vitest";
import { render } from "@testing-library/react";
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
      <QrOnlyRedirect />
    </TeamAccessProvider>
  );
}

describe("QrOnlyRedirect", () => {
  beforeEach(() => {
    navigationState.replace.mockReset();
    navigationState.pathname = "/teams/7/items";
  });

  it("redirects qr-only members away from non-scan pages", () => {
    navigationState.pathname = "/teams/7/items";
    renderGate(true);
    expect(navigationState.replace).toHaveBeenCalledWith("/teams/7/scan");
  });

  it("does not redirect when already on scan", () => {
    navigationState.pathname = "/teams/7/scan";
    renderGate(true);
    expect(navigationState.replace).not.toHaveBeenCalled();
  });

  it("does not redirect when qrOnly is false", () => {
    navigationState.pathname = "/teams/7/items";
    renderGate(false);
    expect(navigationState.replace).not.toHaveBeenCalled();
  });
});
