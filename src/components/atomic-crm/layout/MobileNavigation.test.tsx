import type { ReactNode } from "react";
import { CoreAdminContext } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { render } from "vitest-browser-react";

import { MobileNavigation } from "./MobileNavigation";

const wrapperFor = (roles: string[]) => {
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <CoreAdminContext
      dataProvider={fakeDataProvider({})}
      authProvider={{
        login: () => Promise.resolve(),
        logout: () => Promise.resolve(),
        checkAuth: () => Promise.resolve(),
        checkError: () => Promise.resolve(),
        getPermissions: () => Promise.resolve(),
        getIdentity: () => Promise.resolve({ id: 1, fullName: "Test", roles }),
      }}
      i18nProvider={{
        translate: (key) => key,
        changeLocale: () => Promise.resolve(),
        getLocale: () => "en",
      }}
    >
      {children}
    </CoreAdminContext>
  );
  return Wrapper;
};

describe("MobileNavigation", () => {
  it("puts Sales, Home, the create button, Tasks and Clients in that order for a manager", async () => {
    const screen = await render(<MobileNavigation />, {
      wrapper: wrapperFor(["manager"]),
    });

    await expect
      .element(screen.getByRole("link", { name: "crm.menu.sales" }))
      .toBeVisible();
    const labels = Array.from(
      screen.container.querySelectorAll("nav a, nav button"),
      (el) => el.textContent?.trim() || el.getAttribute("aria-label") || "",
    );
    expect(labels).toEqual([
      "crm.menu.sales",
      "ra.page.dashboard",
      "ra.action.create",
      "resources.tasks.name",
      "resources.contacts.name",
    ]);
  });

  it("gives an installer only the installation tab and no sales tabs", async () => {
    const screen = await render(<MobileNavigation />, {
      wrapper: wrapperFor(["installer"]),
    });

    await expect
      .element(screen.getByRole("link", { name: "crm.menu.installation" }))
      .toBeVisible();
    expect(screen.container.textContent).not.toContain("crm.menu.sales");
  });
});
