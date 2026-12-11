import { Settings } from "lucide-react";
import { useGetIdentity, useTranslate } from "ra-core";
import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { hasSalesRole } from "../providers/commons/canAccess";
import { GlobalSearchButton } from "../search/GlobalSearchButton";

// The top bar of every screen on a phone: the title of the screen on the left, the search and the settings in the
// right corner. There is no Cmd+K on a phone, so this header is the only place reachable from every mobile page.
const MobileHeader = ({ children }: { children: React.ReactNode }) => {
  const translate = useTranslate();
  const { identity } = useGetIdentity();
  // A role without the settings of the company opens only the profile and the sign-out there
  const label =
    identity != null && !hasSalesRole(identity.roles)
      ? translate("crm.profile.title")
      : translate("crm.settings.title");
  return (
    <header
      className="fixed top-0 left-0 right-0 z-10 flex w-full items-center gap-1 border-b bg-secondary pl-4 pr-2"
      style={{
        // the app draws under the status bar of a notched phone: keep the bar clear of it
        paddingTop: "env(safe-area-inset-top)",
        height: "calc(3.5rem + env(safe-area-inset-top))",
      }}
    >
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
      <GlobalSearchButton variant="icon" />
      <Link
        to="/settings"
        aria-label={label}
        className={cn(
          buttonVariants({ variant: "ghost", size: "icon" }),
          "size-11 shrink-0",
        )}
      >
        <Settings className="size-6" />
      </Link>
    </header>
  );
};

export default MobileHeader;
