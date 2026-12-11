import { useGetMany, useTranslate, type Identifier } from "ra-core";
import { Link as RouterLink } from "react-router";

import type { Contact } from "../types";

/**
 * The customer of the request in the grid of the card, next to the partner who brought it: the name (a link to the
 * contact), and under it the phone to call and the e-mail.
 */
export const DealContactFact = ({ ids }: { ids?: Identifier[] }) => {
  const translate = useTranslate();
  const { data } = useGetMany<Contact>(
    "contacts_summary",
    { ids: ids ?? [] },
    { enabled: !!ids?.length },
  );
  if (!ids?.length) return null;
  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs tracking-wide text-muted-foreground">
        {translate("crm.intake.contact")}
      </span>
      {(data ?? []).map((contact) => (
        <div key={contact.id} className="flex min-w-0 flex-col">
          <RouterLink
            to={`/contacts/${contact.id}/show`}
            className="truncate text-sm hover:underline"
          >
            {`${contact.first_name} ${contact.last_name}`.trim()}
          </RouterLink>
          {contact.phone_jsonb?.map((phone, index) => (
            <a
              key={`phone-${index}`}
              href={`tel:${phone.number.replace(/[^\d+]/g, "")}`}
              className="text-sm font-medium text-primary hover:underline"
            >
              {phone.number}
            </a>
          ))}
          {contact.email_jsonb?.map((mail, index) => (
            <a
              key={`mail-${index}`}
              href={`mailto:${mail.email}`}
              className="truncate text-xs text-muted-foreground hover:underline"
            >
              {mail.email}
            </a>
          ))}
        </div>
      ))}
    </div>
  );
};
