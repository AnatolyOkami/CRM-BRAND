import { useQueryClient } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import {
  useDataProvider,
  useGetList,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { describeCommandError } from "../deals/boardUtils";
import { addOrderLink } from "../deals/handoffUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { DealMaterial } from "../types";
import { formatSize } from "./formatSize";

/**
 * Files and links of the deal itself. They can be added at any stage of the pipeline, in the
 * production and after it; the workshops do not see them, a workshop reads only the materials of its own task.
 */
export const DealMaterials = ({
  dealId,
  canEdit,
}: {
  dealId: Identifier;
  canEdit: boolean;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const { data } = useGetList<DealMaterial>("deal_materials", {
    filter: { deal_id: dealId },
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "ASC" },
  });
  const files = (data ?? []).filter((item) => item.kind === "file");
  const links = (data ?? []).filter((item) => item.kind === "link");

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      notify(describeCommandError(code).messageKey, {
        type: "error",
        messageArgs: { code },
      });
    } finally {
      setBusy(false);
      await Promise.all(
        ["deal_materials", "deal_stage_history"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    }
  };

  const onFilesPicked = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    void run(async () => {
      for (const file of Array.from(picked)) {
        try {
          const uploaded = await dataProvider.uploadOrderFile(dealId, file);
          await dataProvider.addDealMaterial({
            dealId,
            kind: "file",
            file: uploaded,
          });
        } catch (error: unknown) {
          if (error instanceof DealCommandError) throw error;
          notify("crm.handoff.upload_error", {
            type: "error",
            messageArgs: { name: file.name },
          });
        }
      }
      if (fileInput.current) fileInput.current.value = "";
    });
  };

  const onAddLink = () => {
    const result = addOrderLink(
      links.map((link) => ({ url: link.url ?? "", label: link.label ?? "" })),
      linkUrl,
      linkLabel,
    );
    if (result.error) {
      setLinkError(
        result.error === "invalid"
          ? "crm.handoff.link_invalid"
          : "crm.handoff.link_duplicate",
      );
      return;
    }
    setLinkError(null);
    void run(async () => {
      await dataProvider.addDealMaterial({
        dealId,
        kind: "link",
        url: linkUrl.trim(),
        label: linkLabel.trim(),
      });
      setLinkUrl("");
      setLinkLabel("");
    });
  };

  const openFile = async (path: string) => {
    try {
      window.open(
        await dataProvider.getOrderFileUrl(path),
        "_blank",
        "noopener,noreferrer",
      );
    } catch {
      notify("crm.order.file_error", { type: "error" });
    }
  };

  return (
    <section
      aria-label={translate("crm.deal_materials.title")}
      className="flex flex-col gap-2"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Paperclip className="h-4 w-4" />
        {translate("crm.deal_materials.title")}
      </h3>
      <p className="text-xs text-muted-foreground">
        {translate("crm.deal_materials.hint")}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-md border bg-card p-3">
          <h4 className="mb-1 text-sm font-semibold">
            {translate("crm.handoff.files")}
          </h4>
          {files.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {translate("crm.handoff.files_none")}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {files.map((file) => (
                <li
                  key={file.id}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="truncate">
                    {file.file_name}
                    {file.file_size ? (
                      <span className="ml-1 text-xs text-muted-foreground">
                        {formatSize(file.file_size)}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void openFile(file.file_path!)}
                    >
                      {translate("crm.order.open")}
                    </Button>
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            dataProvider.removeDealMaterial(file.id),
                          )
                        }
                      >
                        {translate("crm.handoff.remove")}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-2">
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                data-testid="deal-file-input"
                onChange={(event) => onFilesPicked(event.target.files)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                {busy
                  ? translate("crm.handoff.uploading")
                  : translate("crm.handoff.add_files")}
              </Button>
            </div>
          )}
        </div>
        <div className="rounded-md border bg-card p-3">
          <h4 className="mb-1 text-sm font-semibold">
            {translate("crm.handoff.links")}
          </h4>
          {links.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {translate("crm.handoff.links_none")}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {links.map((link) => (
                <li
                  key={link.id}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <a
                    href={link.url!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate text-primary underline-offset-4 hover:underline"
                  >
                    {link.label || link.url}
                  </a>
                  {canEdit && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(() => dataProvider.removeDealMaterial(link.id))
                      }
                    >
                      {translate("crm.handoff.remove")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-2 grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
              <Input
                aria-label={translate("crm.handoff.link_url")}
                placeholder={translate("crm.handoff.link_url")}
                value={linkUrl}
                onChange={(event) => setLinkUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onAddLink();
                  }
                }}
              />
              <Input
                aria-label={translate("crm.handoff.link_label")}
                placeholder={translate("crm.handoff.link_label")}
                value={linkLabel}
                onChange={(event) => setLinkLabel(event.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={onAddLink}
              >
                {translate("crm.handoff.link_add")}
              </Button>
            </div>
          )}
          {linkError && (
            <p className="mt-1 text-xs text-destructive">
              {translate(linkError)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
