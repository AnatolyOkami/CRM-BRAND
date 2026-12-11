import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  ClipboardPlus,
  Factory,
  HardHat,
  Home,
  KanbanSquare,
  ListTodo,
  Plus,
  StickyNote,
  UserPlus,
  Users,
} from "lucide-react";
import { useGetIdentity, useTranslate } from "ra-core";
import {
  Link,
  matchPath,
  useLocation,
  useMatch,
  useNavigate,
} from "react-router";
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

type Section =
  "/" | "/contacts" | "/tasks" | "/deals" | "/production" | "/installation";

/** The section of the bar that the address belongs to; null for a page that has no tab (settings, a company). */
const sectionOf = (pathname: string): Section | null => {
  if (matchPath("/", pathname)) return "/";
  for (const section of [
    "/contacts",
    "/tasks",
    "/deals",
    "/production",
    "/installation",
  ] as const) {
    if (matchPath(`${section}/*`, pathname)) return section;
  }
  return null;
};

/**
 * The tab bar of a phone, as in a native app: five equal places, the current section lit. A sales person has
 * Sales, Home, the round "+" in the middle, Tasks and Clients; the settings are in the right corner of the top bar.
 */
export const MobileNavigation = () => {
  const location = useLocation();
  const translate = useTranslate();
  const { identity } = useGetIdentity();
  const roles = identity?.roles;
  const current = sectionOf(location.pathname);

  const tab = (
    href: Section,
    Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>,
    label: string,
  ) => (
    <NavigationButton
      href={href}
      Icon={Icon}
      label={label}
      isActive={current === href}
    />
  );

  return (
    <nav
      aria-label={translate("crm.navigation.label")}
      className="fixed bottom-0 left-0 right-0 z-50 border-t bg-background/95 backdrop-blur"
      style={{
        // viewport-fit=cover (index.html) lets the app draw under the home bar:
        // keep the bar clear of it on notched phones, installed or not.
        paddingBottom: "env(safe-area-inset-bottom)",
        height: "calc(3.5rem + env(safe-area-inset-bottom))",
      }}
    >
      {identity != null && !hasSalesRole(roles) ? (
        <div className="flex h-14 items-stretch justify-around">
          {hasDesignerRole(roles) &&
            tab("/deals", KanbanSquare, translate("crm.menu.sales"))}
          {hasProductionRole(roles) &&
            tab("/production", Factory, translate("crm.menu.production"))}
          {hasInstallerRole(roles) &&
            tab("/installation", HardHat, translate("crm.menu.installation"))}
        </div>
      ) : (
        <div className="grid h-14 grid-cols-5 items-stretch">
          {tab("/deals", KanbanSquare, translate("crm.menu.sales"))}
          {tab("/", Home, translate("ra.page.dashboard"))}
          <div className="flex items-start justify-center">
            <CreateButton />
          </div>
          {tab(
            "/tasks",
            ListTodo,
            translate("resources.tasks.name", { smart_count: 2 }),
          )}
          {tab(
            "/contacts",
            Users,
            translate("resources.contacts.name", { smart_count: 2 }),
          )}
        </div>
      )}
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
    aria-current={isActive ? "page" : undefined}
    className={cn(
      "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 transition-colors",
      isActive ? "text-primary" : "text-muted-foreground",
    )}
  >
    {isActive && (
      <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />
    )}
    <Icon className="size-6" strokeWidth={isActive ? 2.4 : 1.8} />
    <span
      className={cn(
        "max-w-full truncate text-[0.7rem]",
        isActive ? "font-semibold" : "font-medium",
      )}
    >
      {label}
    </span>
  </Link>
);

const CreateButton = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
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
              className="-mt-4 size-14 rounded-full shadow-lg ring-4 ring-background"
              aria-label={translate("ra.action.create")}
            />
          }
        >
          <Plus className="size-8" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" side="top" sideOffset={12}>
          {/* The request of a customer is what a sales person creates most often */}
          <DropdownMenuItem
            className="h-12 gap-3 px-4 text-base"
            onClick={() => navigate("/deals/create")}
          >
            <ClipboardPlus className="size-5" />
            {translate("crm.board.new_request")}
          </DropdownMenuItem>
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
