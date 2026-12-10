// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  isSiteFormCheck,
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
