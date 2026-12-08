import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders, OptionsMiddleware } from "../_shared/cors.ts";
import { createErrorResponse } from "../_shared/utils.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  isSiteFormCheck,
  isValidKey,
  type IntakeRequest,
  isValidSignature,
  leadFromSiteForm,
  parseIntakeBody,
  siteSubmissionKey,
  statusOfIntakeError,
} from "./intake.ts";

const json = (body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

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
  const rawBody = await req.text();
  const isJson = (req.headers.get("content-type") ?? "").includes("json");
  // A request with the secret in the link is a site form; so is any form post
  const isSiteForm = queryKey !== null || !isJson;

  let payload: unknown;
  if (isJson) {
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

  return json({ ok: true, duplicate: Boolean(data?.duplicate) });
}

Deno.serve((req: Request) => OptionsMiddleware(req, handle));
