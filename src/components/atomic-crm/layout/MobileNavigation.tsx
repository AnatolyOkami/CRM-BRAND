import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  Factory,
  HardHat,
  Home,
  KanbanSquare,
  ListTodo,
  Plus,
  Settings,
  StickyNote,
  UserPlus,
  Users,
} from "lucide-react";
import { useGetIdentity, useTranslate } from "ra-core";
import { Link, matchPath, useLocation, useMatch } from "react-router";
import { ContactCreateSheet } from "../contacts/ContactCreateSheet";
import { useState } from "react";
import { NoteCreateSheet } from "../notes/NoteCreateSheet";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import {
  hasDesignerRole,
  hasInstallerRole,
  hasProductionRole,
  hasSalesRole,
} from "../providers/commons/canAccess";

export const MobileNavigation = () => {
  const location = useLocation();
  const translate = useTranslate();
  const { identity } = useGetIdentity();
  const roles = identity?.roles;

  let currentPath: string | boolean = "/";
  if (matchPath("/", location.pathname)) {
    currentPath = "/";
  } else if (matchPath("/contacts/*", location.pathname)) {
    currentPath = "/contacts";
  } else if (matchPath("/companies/*", location.pathname)) {
    currentPath = "/companies";
  } else if (matchPath("/tasks/*", location.pathname)) {
    currentPath = "/tasks";
  } else if (matchPath("/deals/*", location.pathname)) {
    currentPath = "/deals";
  } else if (matchPath("/production/*", location.pathname)) {
    currentPath = "/production";
  } else if (matchPath("/installation/*", location.pathname)) {
    currentPath = "/installation";
  } else {
    currentPath = false;
  }

  // Check if the app is running as a PWA (standalone mode)
  const isPwa = window.matchMedia("(display-mode: standalone)").matches;
  // Check if it's iOS on the web
  const isWebiOS = /iPad|iPod|iPhone/.test(window.navigator.userAgent);

  return (
    <nav
      aria-label={translate("crm.navigation.label")}
      className="fixed bottom-0 left-0 right-0 z-50 bg-secondary h-14"
      style={{
        // iOS bug: even though viewport is set correctly, the bottom safe area inset is not accounted for
        // So we manually add some padding to avoid the navigation being too close to the home bar
        paddingBottom: isPwa && isWebiOS ? 15 : undefined,
        // We use box-sizing: border-box, so the height contains the padding.
        // To actually increase the padding, we need to increase the height as well
        height:
          "calc(var(--spacing)) * 6" + (isPwa && isWebiOS ? " + 15px" : ""),
      }}
    >
      <div className="flex justify-center">
        {identity != null && !hasSalesRole(roles) ? (
          <>
            {hasDesignerRole(roles) && (
              <NavigationButton
                href="/deals"
                Icon={KanbanSquare}
                label={translate("crm.menu.sales")}
                isActive={currentPath === "/deals"}
              />
            )}
            {hasProductionRole(roles) && (
              <NavigationButton
                href="/production"
                Icon={Factory}
                label={translate("crm.menu.production")}
                isActive={currentPath === "/production"}
              />
            )}
            {hasInstallerRole(roles) && (
              <NavigationButton
                href="/installation"
                Icon={HardHat}
                label={translate("crm.menu.installation")}
                isActive={currentPath === "/installation"}
              />
            )}
            <SettingsButton isProfile />
          </>
        ) : (
          <>
            <NavigationButton
              href="/"
              Icon={Home}
              label={translate("ra.page.dashboard")}
              isActive={currentPath === "/"}
            />
            <NavigationButton
              href="/contacts"
              Icon={Users}
              label={translate("resources.contacts.name", {
                smart_count: 2,
              })}
              isActive={currentPath === "/contacts"}
            />
            <CreateButton />
            <NavigationButton
              href="/tasks"
              Icon={ListTodo}
              label={translate("resources.tasks.name", { smart_count: 2 })}
              isActive={currentPath === "/tasks"}
            />
            <NavigationButton
              href="/deals"
              Icon={KanbanSquare}
              label={translate("crm.menu.sales")}
              isActive={currentPath === "/deals"}
            />
            <SettingsButton />
          </>
        )}
      </div>
    </nav>
  );
};

const NavigationButton = ({
  href,
  Icon,
  label,
  isActive,
}: {
  href: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  label: string;
  isActive: boolean;
}) => (
  <Link
    to={href}
    className={cn(
      buttonVariants({ variant: "ghost" }),
      "flex-col gap-1 h-auto py-2 px-1 rounded-md w-16",
      isActive ? null : "text-muted-foreground",
    )}
  >
    <Icon className="size-6" />
    <span className="text-[0.6rem] font-medium">{label}</span>
  </Link>
);

const CreateButton = () => {
  const translate = useTranslate();
  const contact_id = useMatch("/contacts/:id/*")?.params.id;
  const [contactCreateOpen, setContactCreateOpen] = useState(false);
  const [noteCreateOpen, setNoteCreateOpen] = useState(false);
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);

  return (
    <>
      <ContactCreateSheet
        open={contactCreateOpen}
        onOpenChange={setContactCreateOpen}
      />
      <NoteCreateSheet
        open={noteCreateOpen}
        onOpenChange={setNoteCreateOpen}
        contact_id={contact_id}
      />
      <TaskCreateSheet
        open={taskCreateOpen}
        onOpenChange={setTaskCreateOpen}
        contact_id={contact_id}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="default"
              size="icon"
              className="h-16 w-16 rounded-full -mt-3"
              aria-label={translate("ra.action.create")}
            />
          }
        >
          <Plus className="size-10" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          <DropdownMenuItem
            className="h-12 gap-3 px-4 text-base"
            onClick={() => {
              setContactCreateOpen(true);
            }}
          >
            <UserPlus className="size-5" />
            {translate("resources.contacts.forcedCaseName")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="h-12 gap-3 px-4 text-base"
            onClick={() => {
              setNoteCreateOpen(true);
            }}
          >
            <StickyNote className="size-5" />
            {translate("resources.notes.forcedCaseName")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="h-12 gap-3 px-4 text-base"
            onClick={() => {
              setTaskCreateOpen(true);
            }}
          >
            <ListTodo className="size-5" />
            {translate("resources.tasks.forcedCaseName")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

/** For the roles without the settings of the company the page is only the profile and the sign-out */
const SettingsButton = ({ isProfile = false }: { isProfile?: boolean }) => {
  const translate = useTranslate();
  const location = useLocation();
  const isActive = !!matchPath("/settings", location.pathname);

  return (
    <NavigationButton
      href="/settings"
      Icon={Settings}
      label={translate(isProfile ? "crm.profile.title" : "crm.settings.title")}
      isActive={isActive}
    />
  );
};
