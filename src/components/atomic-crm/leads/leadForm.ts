import { config } from "../root/config";

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

export const MAX_LEAD_FILES = 10;
export const MAX_LEAD_FILE_BYTES = 20 * 1024 * 1024;
const MAX_LEAD_TOTAL_BYTES = 60 * 1024 * 1024;

/** The files of the form are optional and may be of any kind; the server checks the same limits again. Returns the message key or null. */
export const validateLeadFiles = (
  files: Array<Pick<File, "size">>,
): string | null => {
  if (files.length > MAX_LEAD_FILES) return "crm.lead_form.too_many_files";
  if (
    files.some((file) => file.size > MAX_LEAD_FILE_BYTES) ||
    files.reduce((sum, file) => sum + file.size, 0) > MAX_LEAD_TOTAL_BYTES
  ) {
    return "crm.lead_form.file_too_large";
  }
  return null;
};

export interface LeadFormValues {
  name: string;
  /** The phone number of the customer: the one required field */
  contact: string;
  description: string;
  /** Optional: the server keeps it as a line of the description */
  email?: string;
}

const MAX_PHONE_DIGITS = 15;

/**
 * Writes a phone number as it is typed: a Russian number (8..., 7..., 9...) becomes "+7 (900) 123-45-67" step by step,
 * a number that starts with another country code after "+" keeps its digits behind the plus. Anything else typed is dropped.
 */
export const formatPhoneInput = (value: string): string => {
  const digits = value.replace(/\D/g, "");
  if (digits === "") return "";
  if (value.trim().startsWith("+") && digits[0] !== "7") {
    return `+${digits.slice(0, MAX_PHONE_DIGITS)}`;
  }
  let national = digits;
  if (national[0] === "8" || national[0] === "7") national = national.slice(1);
  national = national.slice(0, 10);
  let out = "+7";
  if (national.length > 0) out += ` (${national.slice(0, 3)}`;
  if (national.length >= 3) out += ")";
  if (national.length > 3) out += ` ${national.slice(3, 6)}`;
  if (national.length > 6) out += `-${national.slice(6, 8)}`;
  if (national.length > 8) out += `-${national.slice(8, 10)}`;
  return out;
};

/** A phone number has 10 to 15 digits (a Russian one is complete with 11: +7 and ten more). */
export const isCompletePhone = (value: string): boolean => {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > MAX_PHONE_DIGITS) return false;
  return /^[78]/.test(digits) ? digits.length === 11 : true;
};

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Validation of the short form. The server validates the same rules again: this only gives the
 * answer next to the field instead of after the round trip.
 */
export const validateLeadForm = (
  values: LeadFormValues,
): Record<string, string> => {
  const errors: Record<string, string> = {};
  const contact = values.contact.trim();
  if (!contact) errors.contact = "crm.lead_form.contact_required";
  else if (contact.length > 200) errors.contact = "crm.lead_form.too_long";
  else if (!isCompletePhone(contact)) {
    errors.contact = "crm.lead_form.phone_invalid";
  }
  if (values.name.trim().length > 120) errors.name = "crm.lead_form.too_long";
  if (values.description.trim().length > 4000) {
    errors.description = "crm.lead_form.too_long";
  }
  const email = (values.email ?? "").trim();
  if (email && !EMAIL_PATTERN.test(email)) {
    errors.email = "crm.lead_form.email_invalid";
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
      description: [
        payload.description.trim(),
        payload.email?.trim() ? `E-mail: ${payload.email.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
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
