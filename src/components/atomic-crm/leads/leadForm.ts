import { config } from "../root/config";

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

export const MAX_LEAD_FILES = 5;
export const MAX_LEAD_FILE_BYTES = 10 * 1024 * 1024;
export const LEAD_FILE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "application/pdf",
];

/** The files of the form are optional; the server checks the same limits again. Returns the message key or null. */
export const validateLeadFiles = (
  files: Array<Pick<File, "type" | "size">>,
): string | null => {
  if (files.length > MAX_LEAD_FILES) return "crm.lead_form.too_many_files";
  if (files.some((file) => !LEAD_FILE_TYPES.includes(file.type))) {
    return "crm.lead_form.file_type";
  }
  if (files.some((file) => file.size > MAX_LEAD_FILE_BYTES)) {
    return "crm.lead_form.file_too_large";
  }
  return null;
};

export interface LeadFormValues {
  name: string;
  contact: string;
  description: string;
}

/**
 * Validation of the short form. The server validates the same rules again: this only gives the
 * answer next to the field instead of after the round trip.
 */
export const validateLeadForm = (
  values: LeadFormValues,
): Record<string, string> => {
  const errors: Record<string, string> = {};
  if (!values.contact.trim()) errors.contact = "crm.lead_form.contact_required";
  else if (values.contact.trim().length > 200) {
    errors.contact = "crm.lead_form.too_long";
  }
  if (values.name.trim().length > 120) errors.name = "crm.lead_form.too_long";
  if (values.description.trim().length > 4000) {
    errors.description = "crm.lead_form.too_long";
  }
  return errors;
};

/** The UTM labels of the link of the form; the form runs in a hash router, so both places are read. */
export const readUtm = (
  ...sources: Array<URLSearchParams | undefined>
): Record<string, string> | undefined => {
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    for (const params of sources) {
      const value = params?.get(key)?.trim();
      if (value && !(key in utm)) utm[key] = value.slice(0, 200);
    }
  }
  return Object.keys(utm).length > 0 ? utm : undefined;
};

export type SubmitLeadResult =
  { ok: true; duplicate: boolean } | { ok: false; error: string };

export interface SubmitLeadPayload extends LeadFormValues {
  code: string;
  /** One id per opening of the form: pressing the button twice sends the same lead */
  submissionId: string;
  utm?: Record<string, string>;
  /** A hidden field: people leave it empty, robots fill it */
  website?: string;
  /** Optional pictures: they become a comment of the deal */
  files?: File[];
}

/**
 * Sends the lead to the intake function of the server. In the demo there is no server: the form
 * only pretends, nothing is stored.
 */
export const submitLead = async (
  payload: SubmitLeadPayload,
  fetcher: typeof fetch = fetch,
): Promise<SubmitLeadResult> => {
  if (!config.supabaseUrl) return { ok: true, duplicate: false };
  try {
    const files = payload.files ?? [];
    const fields = {
      code: payload.code,
      submission_id: payload.submissionId,
      name: payload.name.trim(),
      contact: payload.contact.trim(),
      description: payload.description.trim(),
      website: payload.website ?? "",
    };
    const apikey: Record<string, string> = config.supabasePublishableKey
      ? { apikey: config.supabasePublishableKey }
      : {};
    let request: { headers: Record<string, string>; body: string | FormData };
    if (files.length > 0) {
      // The browser sets the content type of a form with the boundary itself
      const form = new FormData();
      for (const [name, value] of Object.entries(fields))
        form.append(name, value);
      if (payload.utm) form.append("utm", JSON.stringify(payload.utm));
      for (const file of files) form.append("files", file, file.name);
      request = { headers: { ...apikey }, body: form };
    } else {
      request = {
        headers: { "Content-Type": "application/json", ...apikey },
        body: JSON.stringify({ ...fields, utm: payload.utm }),
      };
    }
    const response = await fetcher(
      `${config.supabaseUrl}/functions/v1/lead_intake`,
      { method: "POST", ...request },
    );
    if (response.ok) {
      const body = (await response.json()) as { duplicate?: boolean };
      return { ok: true, duplicate: Boolean(body.duplicate) };
    }
    const body = (await response.json().catch(() => ({}))) as {
      message?: string;
    };
    return { ok: false, error: body.message ?? `http_${response.status}` };
  } catch {
    return { ok: false, error: "network" };
  }
};
