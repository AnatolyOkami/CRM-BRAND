import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders, OptionsMiddleware } from "../_shared/cors.ts";
import { createErrorResponse } from "../_shared/utils.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  attachmentUrl,
  checkFiles,
  fileTitle,
  isSiteFormCheck,
  isValidKey,
  type IntakeRequest,
  isValidSignature,
  leadFromSiteForm,
  parseIntakeBody,
  parseUtmField,
  publicApiUrl,
  storedFile,
  siteSubmissionKey,
  statusOfIntakeError,
} from "./intake.ts";

const json = (body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

const ATTACHMENTS_BUCKET =
  Deno.env.get("VITE_ATTACHMENTS_BUCKET") || "attachments";
// A multipart body is read into memory: refuse the obviously oversized ones before reading
const MAX_BODY_BYTES = 64 * 1024 * 1024;

const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
};

/** The fields of a form post (application/x-www-form-urlencoded): a repeated field becomes one comma separated text. */
const fieldsOfForm = (rawBody: string): Record<string, unknown> => {
  const fields: Record<string, string> = {};
  for (const [name, value] of new URLSearchParams(rawBody)) {
    fields[name] = name in fields ? `${fields[name]}, ${value}` : value;
  }
  return fields;
};

// Accepts a lead from the short form of an advertising partner (a public link with a code), from the website of the
// owner (a request signed with a shared secret, header X-Signature), or from a site form builder such as Tilda or
// WordPress, which cannot sign anything: it posts the fields of the form to a link with ?code=...&key=<secret>.
// The idempotency key is submission_id: a repeated submission answers with the same deal.
async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return createErrorResponse(405, "Method Not Allowed");
  }

  const url = new URL(req.url);
  const queryKey = url.searchParams.get("key");
  const contentType = req.headers.get("content-type") ?? "";
  const isMultipart = contentType.includes("multipart/form-data");
  if (isMultipart) {
    const length = Number(req.headers.get("content-length") ?? "0");
    if (length > MAX_BODY_BYTES) {
      return createErrorResponse(413, "files_too_large");
    }
  }
  // A multipart body has no text to sign: only the public form of a partner sends one
  let rawBody = "";
  const files: File[] = [];
  let payload: unknown;
  if (isMultipart) {
    try {
      const form = await req.formData();
      const textFields: Record<string, unknown> = {};
      for (const [name, value] of form.entries()) {
        if (typeof value === "string") textFields[name] = value;
        else if (name === "files" && value.size > 0) files.push(value);
      }
      textFields.utm = parseUtmField(textFields.utm);
      payload = textFields;
    } catch {
      return createErrorResponse(400, "invalid_body");
    }
  } else {
    rawBody = await req.text();
  }
  const isJson = contentType.includes("json");
  // A request with the secret in the link is a site form; so is any form post
  const isSiteForm = queryKey !== null || (!isJson && !isMultipart);

  if (isMultipart) {
    // payload already read
  } else if (isJson) {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return createErrorResponse(400, "invalid_body");
    }
  } else {
    payload = fieldsOfForm(rawBody);
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return createErrorResponse(400, "invalid_body");
  }
  const fields = payload as Record<string, unknown>;
  const code =
    url.searchParams.get("code") ??
    (typeof fields.code === "string" ? fields.code.trim() : "");

  // A signed or public request is checked first; a site form is checked once its secret is known
  let lead: IntakeRequest | null = null;
  if (isSiteForm) {
    if (!/^[0-9a-f]{24}$/.test(code)) {
      return createErrorResponse(422, "invalid_code");
    }
  } else {
    const parsed = parseIntakeBody(fields);
    if (!parsed.ok) {
      return createErrorResponse(422, parsed.error);
    }
    lead = parsed.value;
  }

  const { data: partner, error: partnerError } = await supabaseAdmin.rpc(
    "get_intake_partner",
    { p_code: lead?.code ?? code },
  );
  if (partnerError) {
    console.error("lead_intake: partner lookup failed", partnerError);
    return createErrorResponse(500, "Internal Server Error");
  }
  if (!partner || !partner.is_active) {
    return createErrorResponse(404, "partner_not_found");
  }

  if (isSiteForm) {
    if (
      partner.kind !== "website" ||
      !isValidKey(partner.secret ?? "", queryKey)
    ) {
      return createErrorResponse(401, "invalid_key");
    }
    // The check request of the form builder: answered, nothing is created
    if (isSiteFormCheck(fields)) {
      return json({ ok: true, duplicate: false });
    }
    const submissionId =
      siteSubmissionKey(fields) ??
      // no id from the builder: the same text within ten minutes is one submission (a retry of the builder)
      (
        await sha256Hex(
          `${code}|${JSON.stringify(fields)}|${Math.floor(Date.now() / 600000)}`,
        )
      ).slice(0, 40);
    const parsed = parseIntakeBody({
      ...leadFromSiteForm(fields, submissionId, code),
      website: fields.website,
    });
    if (!parsed.ok) {
      return createErrorResponse(422, parsed.error);
    }
    lead = parsed.value;
  } else if (partner.kind === "website") {
    const signed = await isValidSignature(
      partner.secret ?? "",
      rawBody,
      req.headers.get("x-signature"),
    );
    if (!signed) {
      return createErrorResponse(401, "invalid_signature");
    }
  }

  if (lead === null) {
    return createErrorResponse(500, "Internal Server Error");
  }

  // Robots get the same answer as people, and nothing is created
  if (lead.isRobot) {
    return json({ ok: true, duplicate: false });
  }

  const filesCheck = checkFiles(
    files.map((file) => ({
      name: file.name,
      type: file.type,
      size: file.size,
    })),
  );
  if (!filesCheck.ok) {
    return createErrorResponse(422, filesCheck.error);
  }

  const { data, error } = await supabaseAdmin.rpc("intake_lead", {
    p_partner_code: lead.code,
    p_submission_id: lead.submissionId,
    p_name: lead.name,
    p_contact: lead.contact,
    p_description: lead.description,
    p_utm: lead.utm,
  });
  if (error) {
    const status = statusOfIntakeError(error.message ?? "");
    if (status !== null) {
      return createErrorResponse(status, error.message);
    }
    console.error("lead_intake: intake failed", error);
    return createErrorResponse(500, "Internal Server Error");
  }

  // The files of a repeated submission were stored by the first one
  if (files.length > 0 && !data?.duplicate && data?.deal_id) {
    const stored = await addFilesNote(Number(data.deal_id), files);
    if (!stored) {
      return createErrorResponse(500, "attachments_failed");
    }
  }

  return json({ ok: true, duplicate: Boolean(data?.duplicate) });
}

/** Stores the files and adds one note with them to the deal, where the manager reads the comments. */
async function addFilesNote(dealId: number, files: File[]): Promise<boolean> {
  const apiUrl = publicApiUrl({
    publicApiUrl: Deno.env.get("PUBLIC_API_URL"),
    jwtIssuer: Deno.env.get("SB_JWT_ISSUER"),
    supabaseUrl: Deno.env.get("SUPABASE_URL"),
  });
  const attachments = [];
  for (const file of files) {
    const stored = storedFile(file);
    const path = `${crypto.randomUUID()}.${stored.extension}`;
    const { error } = await supabaseAdmin.storage
      .from(ATTACHMENTS_BUCKET)
      // the bytes, not the File: the storage takes the type of a File itself and ignores the option
      .upload(path, await file.arrayBuffer(), {
        contentType: stored.contentType,
      });
    if (error) {
      console.error("lead_intake: file upload failed", error);
      return false;
    }
    attachments.push({
      src: attachmentUrl(apiUrl, ATTACHMENTS_BUCKET, path),
      title: fileTitle(file.name),
      path,
      type: file.type || stored.contentType,
    });
  }
  const { error } = await supabaseAdmin.from("deal_notes").insert({
    deal_id: dealId,
    // shown to the managers in the comments of the deal, which are in Russian like the title "Заявка от ..."
    text: "Файлы из формы заявки",
    attachments,
  });
  if (error) {
    console.error("lead_intake: note with files failed", error);
    return false;
  }
  return true;
}

Deno.serve((req: Request) => OptionsMiddleware(req, handle));
