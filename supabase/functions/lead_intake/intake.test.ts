// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  attachmentUrl,
  checkFiles,
  fileTitle,
  storedFile,
  parseUtmField,
  publicApiUrl,
  isSiteFormCheck,
  splitFormData,
  isValidKey,
  isValidSignature,
  leadFromSiteForm,
  parseIntakeBody,
  signBody,
  siteSubmissionKey,
  statusOfIntakeError,
} from "./intake";

const CODE = "a1b2c3d4e5f60718293a4b5c";
const valid = {
  code: CODE,
  submission_id: "submission-0001",
  name: "  Алексей ",
  contact: " +7 900 123-45-67 ",
  description: "Баннер 3×6",
};

describe("parseIntakeBody", () => {
  it("trims the text and keeps the fields of a good request", () => {
    const parsed = parseIntakeBody(valid);

    expect(parsed).toEqual({
      ok: true,
      value: {
        code: CODE,
        submissionId: "submission-0001",
        name: "Алексей",
        contact: "+7 900 123-45-67",
        description: "Баннер 3×6",
        utm: null,
        isRobot: false,
      },
    });
  });

  it("needs a contact but not a name or a description", () => {
    const withoutOptional = parseIntakeBody({
      code: CODE,
      submission_id: "submission-0002",
      contact: "a@b.ru",
    });
    const withoutContact = parseIntakeBody({ ...valid, contact: "   " });

    expect(withoutOptional.ok).toBe(true);
    expect(withoutContact).toEqual({ ok: false, error: "contact_required" });
  });

  it("rejects a body that is not an object, a bad code and a short id", () => {
    expect(parseIntakeBody("text")).toEqual({
      ok: false,
      error: "invalid_body",
    });
    expect(parseIntakeBody(null)).toEqual({ ok: false, error: "invalid_body" });
    expect(parseIntakeBody({ ...valid, code: "short" })).toEqual({
      ok: false,
      error: "invalid_code",
    });
    expect(parseIntakeBody({ ...valid, submission_id: "abc" })).toEqual({
      ok: false,
      error: "invalid_submission_id",
    });
  });

  it("rejects too long text", () => {
    const parsed = parseIntakeBody({ ...valid, description: "x".repeat(4001) });

    expect(parsed).toEqual({ ok: false, error: "text_too_long" });
  });

  it("keeps only the usual UTM labels as short strings", () => {
    const parsed = parseIntakeBody({
      ...valid,
      utm: { utm_source: "yandex", utm_term: 5, evil: "x", utm_medium: "" },
    });

    expect(parsed.ok && parsed.value.utm).toEqual({ utm_source: "yandex" });
  });

  it("marks a request with a filled hidden field as a robot", () => {
    const parsed = parseIntakeBody({
      ...valid,
      website: "http://spam.example",
    });

    expect(parsed.ok && parsed.value.isRobot).toBe(true);
  });
});

describe("signature of a website request", () => {
  it("accepts the signature made with the shared secret", async () => {
    const body = JSON.stringify(valid);
    const header = await signBody("secret-1", body);

    expect(header).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(await isValidSignature("secret-1", body, header)).toBe(true);
  });

  it("matches the known HMAC-SHA256 value", async () => {
    // HMAC_SHA256("key", "The quick brown fox jumps over the lazy dog")
    const header = await signBody(
      "key",
      "The quick brown fox jumps over the lazy dog",
    );

    expect(header).toBe(
      "sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  it("rejects another secret, another body, a missing or a malformed header", async () => {
    const body = JSON.stringify(valid);
    const header = await signBody("secret-1", body);

    expect(await isValidSignature("secret-2", body, header)).toBe(false);
    expect(await isValidSignature("secret-1", body + " ", header)).toBe(false);
    expect(await isValidSignature("secret-1", body, null)).toBe(false);
    expect(await isValidSignature("secret-1", body, "sha256=abc")).toBe(false);
    expect(await isValidSignature("", body, header)).toBe(false);
  });
});

describe("statusOfIntakeError", () => {
  it("separates the fault of the request from the fault of the server", () => {
    expect(statusOfIntakeError("partner_not_found")).toBe(404);
    expect(statusOfIntakeError("contact_required")).toBe(422);
    expect(statusOfIntakeError("connection refused")).toBeNull();
  });
});

describe("leadFromSiteForm", () => {
  const code = "a1b2c3d4e5f60718293a4b5c";

  it("takes the name, the phone and the comment of a Tilda form and keeps the other fields in the description", () => {
    const lead = leadFromSiteForm(
      {
        Name: "Алексей",
        Phone: "+7 900 123-45-67",
        Email: "a@example.com",
        Comment: "Баннер 3×6",
        Размер: "3×6",
        formid: "form123",
        tranid: "1234567:891011",
        COOKIES: "x=1",
        utm_source: "yandex",
      },
      "1234567:891011",
      code,
    );
    expect(lead).toEqual({
      code,
      submission_id: "1234567:891011",
      name: "Алексей",
      contact: "+7 900 123-45-67",
      description: "Баннер 3×6\nE-mail: a@example.com\nРазмер: 3×6",
      utm: { utm_source: "yandex" },
    });
  });

  it("reads the request that the WordPress plugin sends: normalized fields plus the original ones", () => {
    const lead = leadFromSiteForm(
      {
        "your-name": "Ольга",
        "your-phone": "8 900 111-22-33",
        "your-message": "Нужна вывеска",
        name: "Ольга",
        phone: "8 900 111-22-33",
        message: "Нужна вывеска",
        page_url: "https://brend.example/signs",
        form_name: "Контакты",
        utm_source: "yandex",
        submission_id: "11111111-2222-3333-4444-555555555555",
      },
      "11111111-2222-3333-4444-555555555555",
      code,
    );
    expect(lead).toEqual({
      code,
      submission_id: "11111111-2222-3333-4444-555555555555",
      name: "Ольга",
      contact: "8 900 111-22-33",
      description: "Нужна вывеска\npage_url: https://brend.example/signs",
      utm: { utm_source: "yandex" },
    });
  });

  it("falls back to the e-mail when the form has no phone", () => {
    const lead = leadFromSiteForm(
      { name: "Ира", email: "i@example.com" },
      "abcdefgh",
      code,
    );
    expect(lead.contact).toBe("i@example.com");
    expect(lead.description).toBeNull();
  });

  it("reads the fields that a WordPress builder nests, and the names of Contact Form 7", () => {
    const lead = leadFromSiteForm(
      {
        form_fields: { name: "Олег", phone: "+7 911 000-00-00" },
        "your-message": "Вывеска",
      },
      "abcdefgh",
      code,
    );
    expect(lead).toMatchObject({
      name: "Олег",
      contact: "+7 911 000-00-00",
      description: "Вывеска",
    });
  });

  it("leaves no contact when the form has neither a phone nor an e-mail", () => {
    expect(
      leadFromSiteForm({ name: "Ира" }, "abcdefgh", code).contact,
    ).toBeNull();
  });
});

describe("site forms", () => {
  it("takes the Tilda transaction as the submission id and ignores a short one", () => {
    expect(siteSubmissionKey({ tranid: "1234567:891011" })).toBe(
      "1234567:891011",
    );
    expect(siteSubmissionKey({ tranid: "12" })).toBeNull();
    expect(
      siteSubmissionKey({ submission_id: "own-key-0001", tranid: "1234567:1" }),
    ).toBe("own-key-0001");
  });

  it("recognises the check request of Tilda", () => {
    expect(isSiteFormCheck({ test: "test" })).toBe(true);
    expect(isSiteFormCheck({ test: "test", name: "x" })).toBe(false);
  });

  it("accepts the secret of the link only when it is exactly the same", () => {
    expect(isValidKey("s3cret-value", "s3cret-value")).toBe(true);
    expect(isValidKey("s3cret-value", "s3cret-valuE")).toBe(false);
    expect(isValidKey("s3cret-value", null)).toBe(false);
    expect(isValidKey("", "")).toBe(false);
  });
});

describe("files of the public form", () => {
  const picture = { name: "a.png", type: "image/png", size: 1000 };

  it("accepts files of any kind, up to ten", () => {
    expect(checkFiles([])).toEqual({ ok: true });
    expect(
      checkFiles([
        picture,
        { name: "layout.cdr", type: "", size: 5 },
        { name: "doc.docx", type: "application/msword", size: 5 },
      ]),
    ).toEqual({ ok: true });
    expect(checkFiles(Array(10).fill(picture))).toEqual({ ok: true });
  });

  it("refuses an eleventh file, a file over twenty megabytes and a heavy set", () => {
    expect(checkFiles(Array(11).fill(picture))).toEqual({
      ok: false,
      error: "too_many_files",
    });
    expect(checkFiles([{ ...picture, size: 20 * 1024 * 1024 + 1 }])).toEqual({
      ok: false,
      error: "file_too_large",
    });
    expect(
      checkFiles(Array(4).fill({ ...picture, size: 19 * 1024 * 1024 })),
    ).toEqual({ ok: false, error: "file_too_large" });
  });

  it("keeps the type of pictures and PDF, everything else is stored as a plain download", () => {
    expect(storedFile({ name: "x.JPG", type: "image/jpeg" })).toEqual({
      extension: "jpg",
      contentType: "image/jpeg",
    });
    expect(storedFile({ name: "plan.dwg", type: "" })).toEqual({
      extension: "dwg",
      contentType: "application/octet-stream",
    });
    expect(storedFile({ name: "photo.heic", type: "image/heic" })).toEqual({
      extension: "heic",
      contentType: "application/octet-stream",
    });
  });

  it("never stores a file that could run in the browser under its own name or type", () => {
    for (const name of ["a.html", "b.svg", "c.js", "d.php", "noext"]) {
      expect(storedFile({ name, type: "text/html" })).toEqual({
        extension: "bin",
        contentType: "application/octet-stream",
      });
    }
    expect(storedFile({ name: "x.exe/../../y", type: "" }).extension).toBe(
      "bin",
    );
  });

  it("shows only the last part of the file name, bounded", () => {
    expect(fileTitle("C:\\Users\\me\\place.png")).toBe("place.png");
    expect(fileTitle("../../etc/passwd")).toBe("passwd");
    expect(fileTitle("")).toBe("file");
    expect(fileTitle("x".repeat(300))).toHaveLength(100);
  });

  it("builds the public address from the API address, not the internal one", () => {
    expect(
      publicApiUrl({
        jwtIssuer: "https://api.example.ru/",
        supabaseUrl: "http://kong:8000",
      }),
    ).toBe("https://api.example.ru");
    expect(publicApiUrl({ jwtIssuer: "http://127.0.0.1:54321/auth/v1" })).toBe(
      "http://127.0.0.1:54321",
    );
    expect(
      publicApiUrl({
        publicApiUrl: "https://a.ru",
        jwtIssuer: "https://b.ru",
      }),
    ).toBe("https://a.ru");
    expect(attachmentUrl("https://a.ru", "attachments", "x.png")).toBe(
      "https://a.ru/storage/v1/object/public/attachments/x.png",
    );
  });

  it("reads the utm labels of a form from their JSON text", () => {
    expect(parseUtmField('{"utm_source":"avito"}')).toEqual({
      utm_source: "avito",
    });
    expect(parseUtmField("not json")).toBeUndefined();
    expect(parseUtmField(undefined)).toBeUndefined();
  });
});

describe("splitFormData", () => {
  it("keeps every non-empty file whatever the field is called and drops empty file parts", () => {
    const form = new FormData();
    form.append("name", "Ольга");
    form.append("files", new File(["a"], "a.png", { type: "image/png" }));
    form.append(
      "logo",
      new File(["bb"], "logo.pdf", { type: "application/pdf" }),
    );
    form.append("files[]", new File([], "empty.txt"));

    const { fields, files } = splitFormData(form);

    expect(fields).toEqual({ name: "Ольга" });
    expect(files.map((file) => file.name)).toEqual(["a.png", "logo.pdf"]);
  });
});
