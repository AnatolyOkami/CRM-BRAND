/** "10.12.2026, 14:30" for the agreed moment of the installation; the free text of the old deals when there is no date. */
export const formatInstallMoment = (
  fields: {
    install_date?: string | null;
    install_time?: string | null;
    install_when?: string | null;
  },
  locale = "ru-RU",
): string => {
  const date = fields.install_date?.trim();
  if (!date) return fields.install_when?.trim() ?? "";
  const parsed = new Date(`${date}T00:00:00`);
  const day = Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString(locale, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
  const time = fields.install_time?.trim().slice(0, 5);
  return time ? `${day}, ${time}` : day;
};

/** The installation data as the forms edit it: every field is a plain string, empty when not set. */
export interface InstallValues {
  address: string;
  date: string;
  time: string;
  contactName: string;
  contactPhone: string;
}

export const installValuesOf = (deal: {
  install_address?: string | null;
  install_date?: string | null;
  install_time?: string | null;
  install_contact_name?: string | null;
  install_contact_phone?: string | null;
}): InstallValues => ({
  address: deal.install_address ?? "",
  date: deal.install_date ?? "",
  time: (deal.install_time ?? "").slice(0, 5),
  contactName: deal.install_contact_name ?? "",
  contactPhone: deal.install_contact_phone ?? "",
});
