// Pure parts of the lead intake: the request body and the signature of a website request.
// No runtime imports, so that the same code runs in Deno and in the unit tests.

export type IntakeRequest = {
  code: string;
  submissionId: string;
  name: string | null;
  contact: string;
  description: string | null;
  utm: Record<string, string> | null;
  // A hidden field of the form that people leave empty and robots fill
  isRobot: boolean;
};

export type ParsedIntake =
  { ok: true; value: IntakeRequest } | { ok: false; error: string };

const MAX_NAME = 120;
const MAX_CONTACT = 200;
const MAX_DESCRIPTION = 4000;
const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
];

const text = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

export function parseIntakeBody(raw: unknown): ParsedIntake {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "invalid_body" };
  }
  const body = raw as Record<string, unknown>;

  const code = text(body.code);
  if (code === null || !/^[0-9a-f]{24}$/.test(code)) {
    return { ok: false, error: "invalid_code" };
  }
  const submissionId = text(body.submission_id);
  if (
    submissionId === null ||
    submissionId.length < 8 ||
    submissionId.length > 100
  ) {
    return { ok: false, error: "invalid_submission_id" };
  }
  const contact = text(body.contact);
  if (contact === null) return { ok: false, error: "contact_required" };
  const name = text(body.name);
  const description = text(body.description);
  if (
    contact.length > MAX_CONTACT ||
    (name?.length ?? 0) > MAX_NAME ||
    (description?.length ?? 0) > MAX_DESCRIPTION
  ) {
    return { ok: false, error: "text_too_long" };
  }

  let utm: Record<string, string> | null = null;
  if (typeof body.utm === "object" && body.utm !== null) {
    const source = body.utm as Record<string, unknown>;
    for (const key of UTM_KEYS) {
      const value = text(source[key]);
      if (value !== null && value.length <= 200) {
        utm = { ...(utm ?? {}), [key]: value };
      }
    }
  }

  return {
    ok: true,
    value: {
      code,
      submissionId,
      name,
      contact,
      description,
      utm,
      isRobot: text(body.website) !== null,
    },
  };
}

const toHex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/** The value of the X-Signature header of a website request: "sha256=" + HMAC-SHA256(secret, raw body). */
export async function signBody(
  secret: string,
  rawBody: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody),
  );
  return `sha256=${toHex(signature)}`;
}

export async function isValidSignature(
  secret: string,
  rawBody: string,
  header: string | null,
): Promise<boolean> {
  if (!header || !secret) return false;
  const expected = await signBody(secret, rawBody);
  const given = header.trim().toLowerCase();
  if (given.length !== expected.length) return false;
  // compare without stopping at the first difference
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  }
  return difference === 0;
}

/** SQL errors of intake_lead that are the fault of the request, with the HTTP status to answer. */
export function statusOfIntakeError(message: string): number | null {
  if (message.includes("partner_not_found")) return 404;
  if (
    message.includes("contact_required") ||
    message.includes("invalid_submission_id") ||
    message.includes("text_too_long")
  ) {
    return 422;
  }
  return null;
}

// --- Site forms (Tilda, WordPress and the like) ----------------------------------------------------------------
// A form builder cannot sign a request or send headers: it posts the fields of the form, as a form or as JSON, to a
// link that carries the code of the partner and its secret. The fields have the names the site owner gave them.

const NAME_KEYS = [
  "name",
  "first_name",
  "fullname",
  "full_name",
  "fio",
  "username",
  "your-name",
  "имя",
  "фио",
];
const PHONE_KEYS = [
  "phone",
  "tel",
  "telephone",
  "mobile",
  "whatsapp",
  "contact",
  "your-phone",
  "your-tel",
  "телефон",
];
const EMAIL_KEYS = ["email", "e-mail", "mail", "your-email", "почта"];
const COMMENT_KEYS = [
  "comment",
  "comments",
  "message",
  "text",
  "textarea",
  "description",
  "question",
  "your-message",
  "комментарий",
  "сообщение",
];
// Fields of the form builders themselves: nothing to show a manager
const TECHNICAL_KEYS = new Set([
  "code",
  "key",
  "submission_id",
  "website",
  "formid",
  "formname",
  "form_id",
  "form_name",
  "tranid",
  "cookies",
  "referer",
  "g-recaptcha-response",
  "utm",
  "test",
  "post_id",
  "form_title",
]);

const isTechnical = (key: string): boolean =>
  TECHNICAL_KEYS.has(key) ||
  key.startsWith("utm_") ||
  key.startsWith("tilda") ||
  key.startsWith("_wp") ||
  key.startsWith("_");

const pick = (fields: Map<string, string>, keys: string[]): string | null => {
  for (const key of keys) {
    const value = fields.get(key);
    if (value) return value;
  }
  return null;
};

/** The submission id Tilda sends is "tranid" (the form and the submission); other builders send none. */
export function siteSubmissionKey(raw: Record<string, unknown>): string | null {
  const id = text(raw.submission_id) ?? text(raw.tranid);
  return id !== null && id.length >= 8 && id.length <= 100 ? id : null;
}

/** Tilda checks the link with a request that holds the single field "test": it is answered and nothing is created. */
export function isSiteFormCheck(raw: Record<string, unknown>): boolean {
  const keys = Object.keys(raw);
  return keys.length === 1 && keys[0].toLowerCase() === "test";
}

/**
 * Turns the fields of a site form into the body of a lead: the name, the phone (else the e-mail), the comment, and
 * every other field of the form as a "label: value" line of the description. Field names are case-insensitive.
 * Nested values (a field that holds an object, as some builders send) are flattened to their text.
 */
export function leadFromSiteForm(
  raw: Record<string, unknown>,
  submissionId: string,
  code: string,
): Record<string, unknown> {
  const fields = new Map<string, string>();
  const labels = new Map<string, string>();
  const add = (label: string, value: unknown) => {
    const flat = Array.isArray(value)
      ? value.map(String).join(", ")
      : typeof value === "object" && value !== null
        ? null
        : value;
    const content = text(flat === null ? null : String(flat ?? ""));
    if (content === null) return;
    const key = label.trim().toLowerCase();
    // form_fields[phone] and the like
    const inner = /\[([^\]]+)\]$/.exec(key)?.[1] ?? key;
    if (!fields.has(inner)) {
      fields.set(inner, content);
      labels.set(inner, label.trim());
    }
  };
  for (const [label, value] of Object.entries(raw)) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      for (const [innerLabel, innerValue] of Object.entries(value)) {
        add(innerLabel, innerValue);
      }
    } else {
      add(label, value);
    }
  }

  const name = pick(fields, NAME_KEYS);
  const phone = pick(fields, PHONE_KEYS);
  const email = pick(fields, EMAIL_KEYS);
  const comment = pick(fields, COMMENT_KEYS);
  const used = new Set<string>();
  for (const [key, value] of fields) {
    if (
      value === name ||
      value === phone ||
      value === email ||
      value === comment
    ) {
      used.add(key);
    }
  }

  const lines: string[] = [];
  if (comment) lines.push(comment);
  if (phone && email) lines.push(`E-mail: ${email}`);
  for (const [key, value] of fields) {
    if (used.has(key) || isTechnical(key)) continue;
    lines.push(`${labels.get(key) ?? key}: ${value}`);
  }

  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const value = fields.get(key);
    if (value) utm[key] = value;
  }

  return {
    code,
    submission_id: submissionId,
    name,
    contact: phone ?? email,
    description: lines.length > 0 ? lines.join("\n") : null,
    ...(Object.keys(utm).length > 0 ? { utm } : {}),
  };
}

/** Whether the secret of a partner was given in the link: compared without stopping at the first difference. */
export function isValidKey(secret: string, given: string | null): boolean {
  if (!secret || !given || given.length !== secret.length) return false;
  let difference = 0;
  for (let i = 0; i < secret.length; i++) {
    difference |= secret.charCodeAt(i) ^ given.charCodeAt(i);
  }
  return difference === 0;
}

// --- Files of the public form ----------------------------------------------------------------------------------
// A contractor may add any file (a photo, a layout, a document, a video) to the lead. They become one note of the deal,
// so the manager sees them in the comments of the deal, not among the files of the order.

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 60 * 1024 * 1024;
const MAX_TITLE = 100;

/**
 * Kinds that a browser shows by itself and that cannot run code: they are stored with their own type. Everything else
 * is stored as a plain download (octet-stream), so that a file such as .html or .svg never runs from the address of the API.
 */
const VIEWABLE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

export type FileInfo = { name: string; type: string; size: number };

export type FilesCheck = { ok: true } | { ok: false; error: string };

export function checkFiles(files: FileInfo[]): FilesCheck {
  if (files.length > MAX_FILES) return { ok: false, error: "too_many_files" };
  if (files.some((file) => file.size > MAX_FILE_BYTES)) {
    return { ok: false, error: "file_too_large" };
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) {
    return { ok: false, error: "file_too_large" };
  }
  return { ok: true };
}

/**
 * The text fields and the files of a multipart request. The public form names its files "files"; a site form
 * (WordPress, a form builder) may name them as it likes, so every non-empty file of the request is a file of the lead.
 */
export function splitFormData(form: FormData): {
  fields: Record<string, unknown>;
  files: File[];
} {
  const fields: Record<string, unknown> = {};
  const files: File[] = [];
  for (const [name, value] of form.entries()) {
    if (typeof value === "string") fields[name] = value;
    else if (value.size > 0) files.push(value);
  }
  return { fields, files };
}

/** The name and the type under which a file is stored; the name is random, the extension is the one of the file when it is harmless. */
export function storedFile(file: Pick<FileInfo, "name" | "type">): {
  extension: string;
  contentType: string;
} {
  const viewable = VIEWABLE_TYPES[file.type];
  if (viewable) return { extension: viewable, contentType: file.type };
  const given = (file.name.split(".").pop() ?? "").toLowerCase();
  const harmless =
    /^[a-z0-9]{1,8}$/.test(given) && !SCRIPT_EXTENSIONS.has(given);
  return {
    extension: harmless && file.name.includes(".") ? given : "bin",
    contentType: "application/octet-stream",
  };
}

// Extensions that a browser or a server may run or render with scripts
const SCRIPT_EXTENSIONS = new Set([
  "html",
  "htm",
  "xhtml",
  "shtml",
  "svg",
  "xml",
  "js",
  "mjs",
  "php",
  "phtml",
  "asp",
  "aspx",
  "jsp",
  "swf",
]);

/** The name shown next to the file: no folders, no control characters, a bounded length. */
export function fileTitle(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.slice(0, MAX_TITLE) || "file";
}

/**
 * The public address of the API as the browser sees it. Inside the stack SUPABASE_URL is an internal address, so the
 * address stored in the note comes from the settings of the function: PUBLIC_API_URL, else the token issuer
 * (API address, with the /auth/v1 tail of the stock local setup removed), else SUPABASE_URL.
 */
export function publicApiUrl(env: {
  publicApiUrl?: string;
  jwtIssuer?: string;
  supabaseUrl?: string;
}): string {
  const raw = env.publicApiUrl || env.jwtIssuer || env.supabaseUrl || "";
  return raw.replace(/\/+$/, "").replace(/\/auth\/v1$/, "");
}

export const attachmentUrl = (apiUrl: string, bucket: string, path: string) =>
  `${apiUrl}/storage/v1/object/public/${bucket}/${path}`;

/** The utm labels of a multipart form arrive as one JSON text. */
export function parseUtmField(value: unknown): unknown {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
