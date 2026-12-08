import { useQueries } from "@tanstack/react-query";
import { useDataProvider, useTranslate } from "ra-core";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { useOffices } from "../offices/useOffices";
import type { FinanceSummaryArgs } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import { formatRub } from "./financeUtils";

/** The offices side by side: the same totals as the cards, one row for each office. */
export const OfficeComparison = ({ args }: { args: FinanceSummaryArgs }) => {
  const translate = useTranslate();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const { offices } = useOffices();
  const active = offices.filter((office) => office.is_active);
  const results = useQueries({
    queries: active.map((office) => ({
      queryKey: ["deals_finance", "summary", { ...args, officeId: office.id }],
      queryFn: () =>
        dataProvider.getFinanceSummary({ ...args, officeId: office.id }),
    })),
  });

  if (active.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="offices-compare">
      <h2 id="offices-compare" className="text-lg font-semibold">
        {translate("crm.analytics.by_office.title")}
      </h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{translate("crm.offices.label")}</TableHead>
            <TableHead className="text-right">
              {translate("crm.analytics.summary.in_work")}
            </TableHead>
            <TableHead className="text-right">
              {translate("crm.analytics.summary.in_work_amount")}
            </TableHead>
            <TableHead className="text-right">
              {translate("crm.analytics.summary.paid")}
            </TableHead>
            <TableHead className="text-right">
              {translate("crm.analytics.summary.remaining")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {active.map((office, index) => {
            const data = results[index]?.data;
            return (
              <TableRow key={office.id}>
                <TableCell className="font-medium">{office.name}</TableCell>
                <TableCell className="text-right">
                  {data ? data.in_work_count : "…"}
                </TableCell>
                <TableCell className="text-right">
                  {data ? formatRub(data.in_work_amount) : "…"}
                </TableCell>
                <TableCell className="text-right">
                  {data ? formatRub(data.paid) : "…"}
                </TableCell>
                <TableCell className="text-right">
                  {data ? formatRub(data.remaining) : "…"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
};
