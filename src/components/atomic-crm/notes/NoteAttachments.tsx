import { Download, Paperclip } from "lucide-react";
import { useTranslate } from "ra-core";

import type { AttachmentNote, ContactNote, DealNote } from "../types";
import { downloadUrl } from "./downloadUrl";

/**
 * Displays persisted note attachments in note show/list views.
 *
 * This component receives a full note record and renders all attachments.
 *
 * @param props.note - Note record containing attachments to render.
 * @returns `null` when there are no attachments, otherwise attachment previews and links.
 */
export const NoteAttachments = ({ note }: { note: ContactNote | DealNote }) => {
  const translate = useTranslate();
  if (!note.attachments || note.attachments.length === 0) {
    return null;
  }

  const imageAttachments = note.attachments.filter(
    (attachment: AttachmentNote) => isImageMimeType(attachment.type),
  );
  const otherAttachments = note.attachments.filter(
    (attachment: AttachmentNote) => !isImageMimeType(attachment.type),
  );

  return (
    <div className="mt-2 flex flex-col gap-3">
      {/* A picture is shown on the screen at once, in its own size up to the width of the card: no new tab. The
          right button of the mouse (or a long press on a phone) saves it, and so does the link under it. */}
      {imageAttachments.map((attachment: AttachmentNote, index: number) => (
        <figure key={index} className="flex max-w-full flex-col gap-1">
          <img
            src={attachment.src}
            alt={attachment.title}
            loading="lazy"
            className="max-h-[32rem] max-w-full self-start rounded border border-border object-contain"
          />
          <figcaption className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="break-all">{attachment.title}</span>
            <a
              href={downloadUrl(attachment.src, attachment.title)}
              download={attachment.title}
              className="inline-flex items-center gap-1 text-primary underline hover:no-underline"
              onClick={(e) => e.stopPropagation()}
            >
              <Download className="h-3.5 w-3.5" />
              {translate("crm.attachments.download")}
            </a>
          </figcaption>
        </figure>
      ))}
      {/* A PDF and any other file opens in its own tab (a browser shows a PDF, and saves what it cannot show) */}
      {otherAttachments.map((attachment: AttachmentNote, index: number) => (
        <div key={index} className="flex items-center gap-2">
          <Paperclip className="w-4 h-4" />
          <a
            href={attachment.src}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:no-underline"
            onClick={(e) => e.stopPropagation()}
          >
            {attachment.title}
          </a>
        </div>
      ))}
    </div>
  );
};

// Pictures that every browser draws; other image kinds (HEIC from a phone, TIFF, RAW) would show a broken picture
const SHOWN_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
];

/**
 * Checks whether an attachment can be drawn as a thumbnail by a browser. Any other file is shown as a link.
 *
 * @param mimeType - The attachment mime type.
 * @returns `true` when the browser can draw this kind of picture.
 */
const isImageMimeType = (mimeType?: string): boolean =>
  mimeType !== undefined && SHOWN_IMAGE_TYPES.includes(mimeType);
