import { useQuery } from "@tanstack/react-query";
import { useDataProvider, useTranslate } from "ra-core";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";

import type { Contact } from "../types";
import { searchAddresses } from "./addressSearch";

const MIN_QUERY_LENGTH = 2;
const SEARCH_DELAY_MS = 350;

const useDebounced = (value: string) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return debounced;
};

const Suggestions = ({
  items,
}: {
  items: { key: string; label: string; hint?: string; onPick: () => void }[];
}) =>
  items.length === 0 ? null : (
    <ul className="flex max-h-48 flex-col overflow-y-auto rounded-md border bg-popover text-sm">
      {items.map((item) => (
        <li key={item.key}>
          <button
            type="button"
            className="flex w-full flex-col px-2.5 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            onClick={item.onPick}
          >
            <span>{item.label}</span>
            {item.hint && (
              <span className="text-xs text-muted-foreground">{item.hint}</span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );

/** An address typed by hand, with suggestions from the map of the region while the user types. */
export const AddressEditor = ({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) => {
  const translate = useTranslate();
  const query = useDebounced(value.trim());
  // a picked suggestion fills the input: it must not start a new search for itself
  const [picked, setPicked] = useState<string | null>(null);
  const enabled = query.length >= MIN_QUERY_LENGTH && query !== picked;
  const { data = [], isFetching } = useQuery({
    queryKey: ["install_address_search", query],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => searchAddresses(query, signal).catch(() => []),
  });

  return (
    <div className="flex flex-col gap-2">
      <Input
        value={value}
        maxLength={300}
        autoFocus={autoFocus}
        placeholder={translate("crm.install.address_placeholder")}
        aria-label={translate("crm.install.address")}
        onChange={(event) => onChange(event.target.value)}
      />
      {enabled && (
        <Suggestions
          items={data.map((address) => ({
            key: address,
            label: address,
            onPick: () => {
              setPicked(address);
              onChange(address);
            },
          }))}
        />
      )}
      {enabled && !isFetching && data.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {translate("crm.install.address_none")}
        </p>
      )}
    </div>
  );
};

const useContactSuggestions = (text: string) => {
  const dataProvider = useDataProvider();
  const query = useDebounced(text.trim());
  const enabled = query.length >= MIN_QUERY_LENGTH;
  const { data = [] } = useQuery({
    queryKey: ["install_contact_search", query],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      try {
        const result = await dataProvider.getList<Contact>("contacts", {
          pagination: { page: 1, perPage: 6 },
          sort: { field: "last_seen", order: "DESC" },
          filter: { q: query },
        });
        return result.data;
      } catch {
        // staff without access to the contacts (a designer) type the data by hand
        return [];
      }
    },
  });
  return { enabled, contacts: data };
};

const contactName = (contact: Contact) =>
  [contact.first_name, contact.last_name].filter(Boolean).join(" ");

/**
 * The contact person (or the phone, with `by="phone"`): typed by hand or found among the contacts of the CRM.
 * Picking a contact gives both its name and its first phone.
 */
export const ContactEditor = ({
  by,
  value,
  onChange,
  onPickContact,
  autoFocus,
}: {
  by: "name" | "phone";
  value: string;
  onChange: (value: string) => void;
  onPickContact: (contact: { name: string; phone: string }) => void;
  autoFocus?: boolean;
}) => {
  const translate = useTranslate();
  const [picked, setPicked] = useState<string | null>(null);
  const { enabled, contacts } = useContactSuggestions(
    value === picked ? "" : value,
  );
  const label = translate(
    by === "name" ? "crm.install.contact_name" : "crm.install.contact_phone",
  );

  return (
    <div className="flex flex-col gap-2">
      <Input
        value={value}
        type={by === "phone" ? "tel" : "text"}
        maxLength={by === "phone" ? 60 : 120}
        autoFocus={autoFocus}
        aria-label={label}
        placeholder={translate(
          by === "name"
            ? "crm.install.contact_placeholder"
            : "crm.install.phone_placeholder",
        )}
        onChange={(event) => onChange(event.target.value)}
      />
      {enabled && (
        <Suggestions
          items={contacts.map((contact) => {
            const phone = contact.phone_jsonb?.[0]?.number ?? "";
            const name = contactName(contact);
            return {
              key: String(contact.id),
              label: by === "name" ? name : phone || name,
              hint: by === "name" ? phone : name,
              onPick: () => {
                setPicked(by === "name" ? name : phone);
                onPickContact({ name, phone });
              },
            };
          })}
        />
      )}
    </div>
  );
};

/** The small calendar and the clock of the browser: the same on a phone and on a PC. */
export const DateTimeEditor = ({
  date,
  time,
  onChange,
  autoFocus,
}: {
  date: string;
  time: string;
  onChange: (value: { date: string; time: string }) => void;
  autoFocus?: boolean;
}) => {
  const translate = useTranslate();
  return (
    <div className="flex flex-wrap gap-2">
      <Input
        type="date"
        className="w-auto min-w-40"
        value={date}
        min="2000-01-01"
        max="2100-12-31"
        autoFocus={autoFocus}
        aria-label={translate("crm.install.date")}
        onChange={(event) => onChange({ date: event.target.value, time })}
      />
      <Input
        type="time"
        className="w-auto min-w-28"
        value={time}
        disabled={!date}
        aria-label={translate("crm.install.time")}
        onChange={(event) => onChange({ date, time: event.target.value })}
      />
    </div>
  );
};
