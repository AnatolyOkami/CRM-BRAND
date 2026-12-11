import { render } from "vitest-browser-react";

import type { DealNote } from "../types";
import { downloadUrl } from "./downloadUrl";
import { NoteAttachments } from "./NoteAttachments";

const note = (
  attachments: Array<{
    src: string;
    title: string;
    path: string;
    type: string;
  }>,
): DealNote =>
  ({ id: 1, deal_id: 1, text: "", attachments }) as unknown as DealNote;

describe("NoteAttachments", () => {
  it("shows a picture on the screen with a save link and no link that opens a new tab", async () => {
    const screen = await render(
      <NoteAttachments
        note={note([
          {
            src: "https://api.example.ru/storage/v1/object/public/attachments/a.png",
            title: "logo.png",
            path: "a.png",
            type: "image/png",
          },
        ])}
      />,
    );

    await expect
      .element(screen.getByRole("img", { name: "logo.png" }))
      .toBeVisible();
    const save = screen.getByRole("link");
    await expect
      .element(save)
      .toHaveAttribute(
        "href",
        "https://api.example.ru/storage/v1/object/public/attachments/a.png?download=logo.png",
      );
    await expect.element(save).not.toHaveAttribute("target");
  });

  it("opens a PDF in a new tab", async () => {
    const screen = await render(
      <NoteAttachments
        note={note([
          {
            src: "https://api.example.ru/storage/v1/object/public/attachments/b.pdf",
            title: "price.pdf",
            path: "b.pdf",
            type: "application/pdf",
          },
        ])}
      />,
    );

    await expect
      .element(screen.getByRole("link", { name: "price.pdf" }))
      .toHaveAttribute("target", "_blank");
    await expect.element(screen.getByRole("img")).not.toBeInTheDocument();
  });
});

describe("downloadUrl", () => {
  it("asks the storage for a saved file and leaves other addresses alone", () => {
    expect(
      downloadUrl("https://x/storage/v1/object/public/a/b.png", "лого 1.png"),
    ).toBe(
      "https://x/storage/v1/object/public/a/b.png?download=%D0%BB%D0%BE%D0%B3%D0%BE%201.png",
    );
    expect(downloadUrl("https://other.example/file.png", "f.png")).toBe(
      "https://other.example/file.png",
    );
  });
});
