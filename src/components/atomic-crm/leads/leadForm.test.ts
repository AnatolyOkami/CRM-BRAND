import { describe, expect, it, vi } from "vitest";

import { partnerFormUrl, intakeEndpointUrl } from "./partnerLinks";
import {
  readUtm,
  submitLead,
  validateLeadFiles,
  validateLeadForm,
  formatPhoneInput,
} from "./leadForm";

vi.mock("../root/config", () => ({
  config: {
    supabaseUrl: "https://api.example.ru",
    supabasePublishableKey: "pk",
  },
}));

const payload = {
  code: "a1b2c3d4e5f60718293a4b5c",
  submissionId: "11111111-2222-3333-4444-555555555555",
  name: " Алексей ",
  contact: " +7 900 123-45-67 ",
  description: " Баннер ",
};

describe("validateLeadForm", () => {
  it("needs a complete phone number and nothing else", () => {
    expect(
      validateLeadForm({ name: "", contact: "  ", description: "" }),
    ).toEqual({ contact: "crm.lead_form.contact_required" });
    expect(
      validateLeadForm({ name: "", contact: "+7 (900) 12", description: "" }),
    ).toEqual({ contact: "crm.lead_form.phone_invalid" });
    expect(
      validateLeadForm({ name: "", contact: "a@b.ru", description: "" }),
    ).toEqual({ contact: "crm.lead_form.phone_invalid" });
    expect(
      validateLeadForm({
        name: "",
        contact: "+7 (900) 123-45-67",
        description: "",
      }),
    ).toEqual({});
  });

  it("accepts a foreign number and refuses a wrong e-mail", () => {
    expect(
      validateLeadForm({ name: "", contact: "+380441234567", description: "" }),
    ).toEqual({});
    expect(
      validateLeadForm({
        name: "",
        contact: "+7 (900) 123-45-67",
        description: "",
        email: "not-an-email",
      }),
    ).toEqual({ email: "crm.lead_form.email_invalid" });
  });

  it("refuses text that the server would refuse", () => {
    const errors = validateLeadForm({
      name: "x".repeat(121),
      contact: "9".repeat(201),
      description: "z".repeat(4001),
    });

    expect(Object.keys(errors).sort()).toEqual([
      "contact",
      "description",
      "name",
    ]);
  });
});

describe("formatPhoneInput", () => {
  it.each([
    ["8", "+7"],
    ["89001234567", "+7 (900) 123-45-67"],
    ["9001234567", "+7 (900) 123-45-67"],
    ["+7 900 123 45 67 999", "+7 (900) 123-45-67"],
    ["+7 (90", "+7 (90"],
    ["+380441234567", "+380441234567"],
    ["abc", ""],
  ])("writes %s as %s", (typed, written) => {
    expect(formatPhoneInput(typed)).toBe(written);
  });
});

describe("readUtm", () => {
  it("collects the labels from the address and from the hash, the first source wins", () => {
    const utm = readUtm(
      new URLSearchParams("utm_source=yandex&x=1"),
      new URLSearchParams("utm_source=other&utm_campaign=spring"),
    );

    expect(utm).toEqual({ utm_source: "yandex", utm_campaign: "spring" });
  });

  it("returns nothing when there are no labels", () => {
    expect(readUtm(new URLSearchParams("x=1"), undefined)).toBeUndefined();
  });
});

describe("partner links", () => {
  it("builds the address of the form for the hash router", () => {
    expect(
      partnerFormUrl("abc", {
        origin: "https://crm.example.ru",
        pathname: "/",
      }),
    ).toBe("https://crm.example.ru/#/lead/abc");
  });

  it("builds the address of the intake function without a double slash", () => {
    expect(intakeEndpointUrl("https://api.example.ru/")).toBe(
      "https://api.example.ru/functions/v1/lead_intake",
    );
  });
});

describe("validateLeadFiles", () => {
  const picture = { size: 1000 };

  it("accepts no files and files of any kind", () => {
    expect(validateLeadFiles([])).toBeNull();
    expect(validateLeadFiles([picture, { size: 5 }])).toBeNull();
  });

  it("refuses too many files, a big file and a heavy set", () => {
    expect(validateLeadFiles(Array(11).fill(picture))).toBe(
      "crm.lead_form.too_many_files",
    );
    expect(validateLeadFiles([{ size: 20 * 1024 * 1024 + 1 }])).toBe(
      "crm.lead_form.file_too_large",
    );
    expect(validateLeadFiles(Array(4).fill({ size: 19 * 1024 * 1024 }))).toBe(
      "crm.lead_form.file_too_large",
    );
  });
});

describe("submitLead", () => {
  it("sends the files as a form with the fields, without a fixed content type", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, duplicate: false })),
    );
    const photo = new File(["pixels"], "place.png", { type: "image/png" });

    const result = await submitLead(
      { ...payload, utm: { utm_source: "avito" }, files: [photo] },
      fetcher as unknown as typeof fetch,
    );

    expect(result).toEqual({ ok: true, duplicate: false });
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(headers.apikey).toBe("pk");
    const form = init.body as FormData;
    expect(form.get("contact")).toBe("+7 900 123-45-67");
    expect(form.get("utm")).toBe('{"utm_source":"avito"}');
    expect((form.getAll("files")[0] as File).name).toBe("place.png");
  });

  it("adds the e-mail to the comment of the lead", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, duplicate: false })),
    );

    await submitLead(
      { ...payload, email: " olga@example.com " },
      fetcher as unknown as typeof fetch,
    );

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).description).toBe(
      "Баннер\nE-mail: olga@example.com",
    );
  });

  it("sends the trimmed lead with the submission id and the key of the project", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, duplicate: false })),
    );

    const result = await submitLead(
      payload,
      fetcher as unknown as typeof fetch,
    );

    expect(result).toEqual({ ok: true, duplicate: false });
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.example.ru/functions/v1/lead_intake");
    expect((init.headers as Record<string, string>).apikey).toBe("pk");
    expect(JSON.parse(init.body as string)).toMatchObject({
      code: payload.code,
      submission_id: payload.submissionId,
      name: "Алексей",
      contact: "+7 900 123-45-67",
      description: "Баннер",
    });
  });

  it("reports the code of an error answer and a network failure", async () => {
    const refused = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "partner_not_found" }), {
          status: 404,
        }),
    );
    const broken = vi.fn(async () => {
      throw new Error("offline");
    });

    expect(
      await submitLead(payload, refused as unknown as typeof fetch),
    ).toEqual({ ok: false, error: "partner_not_found" });
    expect(
      await submitLead(payload, broken as unknown as typeof fetch),
    ).toEqual({ ok: false, error: "network" });
  });
});
