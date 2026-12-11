import { Error } from "@/components/admin/error";
import { Notification } from "@/components/admin/notification";
import { Skeleton } from "@/components/ui/skeleton";
import { Suspense, type ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { ScrollRestoration, useLocation } from "react-router";
import { useTranslate } from "ra-core";

import { DataImportProvider } from "../dataImport/DataImportProvider";
import { useConfigurationLoader } from "../root/useConfigurationLoader";
import { NewLeadAlert } from "../leads/NewLeadAlert";
import { MobileContent } from "./MobileContent";
import MobileHeader from "./MobileHeader";
import { MobileNavigation } from "./MobileNavigation";
import { PullToRefresh } from "./PullToRefresh";

// The screens that draw no top bar of their own get one here: the title of the screen, the search and the settings
const TITLED_SCREENS: Array<{ prefix: string; titleKey: string }> = [
  { prefix: "/deals", titleKey: "crm.menu.sales" },
  { prefix: "/production", titleKey: "crm.menu.production" },
  { prefix: "/installation", titleKey: "crm.menu.installation" },
  { prefix: "/completed", titleKey: "crm.menu.completed" },
];

export const MobileLayout = ({ children }: { children: ReactNode }) => {
  useConfigurationLoader();
  const translate = useTranslate();
  const { pathname } = useLocation();
  const titled = TITLED_SCREENS.find(
    ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const screen = titled ? (
    <>
      <MobileHeader>
        <h1 className="truncate text-xl font-semibold">
          {translate(titled.titleKey)}
        </h1>
      </MobileHeader>
      <MobileContent>{children}</MobileContent>
    </>
  ) : (
    children
  );
  return (
    <DataImportProvider>
      <ScrollRestoration />
      <PullToRefresh />
      <ErrorBoundary FallbackComponent={Error}>
        <Suspense fallback={<Skeleton className="h-12 w-12 rounded-full" />}>
          {screen}
        </Suspense>
      </ErrorBoundary>
      <MobileNavigation />
      <NewLeadAlert />
      <Notification mobileOffset={{ bottom: "72px" }} />
    </DataImportProvider>
  );
};
