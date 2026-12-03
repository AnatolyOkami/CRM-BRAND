import { useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Paperclip } from "lucide-react";
import {
  useDataProvider,
  useGetList,
  useLocaleState,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

import { describeCommandError } from "../deals/boardUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import { staffName } from "../sales/staff";
import { useStaffDirectory } from "../sales/useStaffDirectory";
import type { NoteFile, OrderNote, ProductionOrder } from "../types";
import { formatSize } from "../workshops/formatSize";

/**
 * The notes on a task of a workshop: a short text, files, and a message for the installer. The workshop and
 * the managers write; everybody who reads the task reads the notes (the installer only the ones meant for them).
 */
export const OrderNotes = ({
  order,
  canWrite,
}: {
  order: ProductionOrder;
  canWrite: boolean;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [locale = "ru"] = useLocaleState();
  const fileInput = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<NoteFile[]>([]);
  const [forInstaller, setForInstaller] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: staff = [] } = useStaffDirectory();
  const { data: notes = [] } = useGetList<OrderNote>(
    "production_order_notes",
    {
      filter: { order_id: order.id },
      pagination: { page: 1, perPage: 100 },
      sort: { field: "id", order: "ASC" },
    },
    { refetchInterval: 20000 },
  );

  const authorOf = (id: OrderNote["author_id"]) => {
    const person = staff.find((member) => member.id === id);
    return person ? staffName(person) : "";
  };

  const fail = (error: unknown) => {
    const code = error instanceof DealCommandError ? error.code : "unknown";
    const view = describeCommandError(code);
    notify(view.messageKey, {
      type: view.conflict ? "warning" : "error",
      messageArgs: { code },
    });
  };

  const pick = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    setBusy(true);
    let current = files;
    for (const file of Array.from(picked)) {
      try {
        const uploaded = await dataProvider.uploadOrderFile(
          order.deal_id,
          file,
        );
        current = [...current, uploaded];
        setFiles(current);
      } catch {
        notify("crm.handoff.upload_error", {
          type: "error",
          messageArgs: { name: file.name },
        });
      }
    }
    setBusy(false);
    if (fileInput.current) fileInput.current.value = "";
  };

  const submit = async () => {
    if (!body.trim() && files.length === 0) return;
    setBusy(true);
    try {
      await dataProvider.addOrderNote({
        orderId: order.id,
        body,
        forInstaller,
        files,
      });
      setBody("");
      setFiles([]);
      setForInstaller(false);
      notify("crm.order_notes.added", { type: "success" });
      await Promise.all(
        ["production_order_notes", "production_orders"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    } catch (error: unknown) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const openFile = async (path: string) => {
    try {
      const url = await dataProvider.getOrderFileUrl(path);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      notify("crm.order.file_error", { type: "error" });
    }
  };

  return (
    <section
      aria-label={translate("crm.order_notes.title")}
      className="flex flex-col gap-2 rounded-md border p-3"
    >
      <h4 className="flex items-center gap-2 text-sm font-semibold">
        <MessageSquare className="h-4 w-4" />
        {translate("crm.order_notes.title")}
      </h4>
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.order_notes.none")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.map((note) => (
            <li key={note.id} className="rounded-md bg-muted/50 p-2 text-sm">
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {authorOf(note.author_id)}
                </span>
                <span>
                  {new Date(note.created_at).toLocaleString(locale, {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                {note.for_installer && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
                    {translate("crm.order_notes.for_installer_badge")}
                  </span>
                )}
              </p>
              {note.body && (
                <p className="whitespace-pre-line break-words">{note.body}</p>
              )}
              {note.files.length > 0 && (
                <ul className="mt-1 flex flex-wrap gap-2">
                  {note.files.map((file) => (
                    <li key={file.path}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void openFile(file.path)}
                      >
                        <Paperclip className="h-3 w-3" />
                        <span className="max-w-40 truncate">{file.name}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <div className="flex flex-col gap-2">
          <textarea
            aria-label={translate("crm.order_notes.placeholder")}
            placeholder={translate("crm.order_notes.placeholder")}
            value={body}
            maxLength={2000}
            onChange={(event) => setBody(event.target.value)}
            className="min-h-20 max-h-[30dvh] w-full resize-y rounded-md border bg-background p-2 text-sm"
          />
          {files.length > 0 && (
            <ul className="flex flex-col gap-1">
              {files.map((file) => (
                <li
                  key={file.path}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="min-w-0 truncate">
                    {file.name}{" "}
                    <span className="text-xs text-muted-foreground">
                      {file.size != null ? formatSize(file.size) : ""}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setFiles(files.filter((item) => item.path !== file.path))
                    }
                  >
                    {translate("crm.handoff.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={forInstaller}
              onChange={(event) => setForInstaller(event.target.checked)}
            />
            {translate("crm.order_notes.for_installer")}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              multiple
              className="hidden"
              data-testid="note-file-input"
              onChange={(event) => void pick(event.target.files)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              <Paperclip className="h-4 w-4" />
              {translate("crm.order_notes.attach")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || (!body.trim() && files.length === 0)}
              onClick={() => void submit()}
            >
              {translate("crm.order_notes.add")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
};
