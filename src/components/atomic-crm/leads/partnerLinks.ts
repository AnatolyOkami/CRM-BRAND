/** The public address of the short form of a partner; the app uses a hash router. */
export const partnerFormUrl = (
  code: string,
  location: Pick<Location, "origin" | "pathname"> = window.location,
): string => `${location.origin}${location.pathname}#/lead/${code}`;

/**
 * The link for a form builder that cannot sign requests (Tilda, WordPress): the public hook of the API domain, with the
 * code of the partner and its secret. The hook adds the project key and forwards to the intake function.
 */
export const siteHookUrl = (
  supabaseUrl: string | undefined,
  code: string,
  secret: string,
): string =>
  `${(supabaseUrl ?? "").replace(/\/+$/, "")}/hook/lead?code=${encodeURIComponent(code)}&key=${encodeURIComponent(secret)}`;

/** The address that a website sends its signed requests to. */
export const intakeEndpointUrl = (supabaseUrl: string | undefined): string =>
  `${(supabaseUrl ?? "").replace(/\/+$/, "")}/functions/v1/lead_intake`;
