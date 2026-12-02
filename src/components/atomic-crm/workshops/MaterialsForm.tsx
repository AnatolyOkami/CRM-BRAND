import {
  useDataProvider,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { addOrderLink } from "../deals/handoffUtils";
import type { CrmDataProvider } from "../providers/types";
import type { OrderLink, UploadedOrderFile } from "../types";
import { formatSize } from "./formatSize";

/**
 * The files and the links of one sending, in two separate blocks. A file is uploaded to the private
 * bucket at once, so that the sending only refers to it; the lists belong to the form until it is sent.
 */
export const MaterialsForm = ({
  dealId,
  files,
  links,
  filesError,
  filesRequired,
  onFilesChange,
  onLinksChange,
  onUploadingChange,
}: {
  dealId: Identifier;
  files: UploadedOrderFile[];
  links: OrderLink[];
  filesError?: string;
  filesRequired?: boolean;
  onFilesChange: (files: UploadedOrderFile[]) => void;
  onLinksChange: (links: OrderLink[]) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  const onFilesPicked = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    setUploading(true);
    onUploadingChange?.(true);
    let current = files;
    for (const file of Array.from(picked)) {
      try {
        const uploaded = await dataProvider.uploadOrderFile(dealId, file);
        current = [...current, uploaded];
        onFilesChange(current);
      } catch {
        notify("crm.handoff.upload_error", {
          type: "error",
          messageArgs: { name: file.name },
        });
      }
    }
    setUploading(false);
    onUploadingChange?.(false);
    if (fileInput.current) fileInput.current.value = "";
  };

  const onAddLink = () => {
    const result = addOrderLink(links, linkUrl, linkLabel);
    if (result.error) {
      setLinkError(
        result.error === "invalid"
          ? "crm.handoff.link_invalid"
          : "crm.handoff.link_duplicate",
      );
      return;
    }
    onLinksChange(result.links);
    setLinkUrl("");
    setLinkLabel("");
    setLinkError(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2 rounded-md border bg-card p-3">
        <legend className="px-1 text-sm font-medium">
          {translate("crm.handoff.files")}
          {filesRequired ? " *" : ""}
        </legend>
        {files.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {translate("crm.handoff.files_none")}
          </p>
        ) : (
          <>
            <p className="text-sm font-medium">
              {translate("crm.handoff.files_count", { count: files.length })}
            </p>
            <ul className="flex flex-col gap-1">
              {files.map((file) => (
                <li
                  key={file.path}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="truncate">
                    {file.name}{" "}
                    <span className="text-xs text-muted-foreground">
                      {formatSize(file.size)}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onFilesChange(
                        files.filter((item) => item.path !== file.path),
                      )
                    }
                  >
                    {translate("crm.handoff.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        {filesError && (
          <p className="text-xs text-destructive">{translate(filesError)}</p>
        )}
        <div>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            data-testid="send-file-input"
            onChange={(event) => void onFilesPicked(event.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
          >
            {uploading
              ? translate("crm.handoff.uploading")
              : translate("crm.handoff.add_files")}
          </Button>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2 rounded-md border bg-card p-3">
        <legend className="px-1 text-sm font-medium">
          {translate("crm.handoff.links")}
        </legend>
        {links.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {translate("crm.handoff.links_none")}
          </p>
        ) : (
          <>
            <p className="text-sm font-medium">
              {translate("crm.handoff.links_count", { count: links.length })}
            </p>
            <ul className="flex flex-col gap-1">
              {links.map((link) => (
                <li
                  key={link.url}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="truncate">{link.label || link.url}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onLinksChange(
                        links.filter((item) => item.url !== link.url),
                      )
                    }
                  >
                    {translate("crm.handoff.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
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
          <Button type="button" variant="outline" size="sm" onClick={onAddLink}>
            {translate("crm.handoff.link_add")}
          </Button>
        </div>
        {linkError && (
          <p className="text-xs text-destructive">{translate(linkError)}</p>
        )}
      </fieldset>
    </div>
  );
};
