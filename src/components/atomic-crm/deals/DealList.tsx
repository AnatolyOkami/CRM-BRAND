import type { ReactNode } from "react";
import type { InputProps } from "ra-core";
import {
  useCanAccess,
  useGetIdentity,
  useListContext,
  useTranslate,
} from "ra-core";
import { matchPath, useLocation } from "react-router";
import { AutocompleteArrayInput } from "@/components/admin/autocomplete-array-input";
import { AutocompleteInput } from "@/components/admin/autocomplete-input";
import { CreateButton } from "@/components/admin/create-button";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { ReferenceInput } from "@/components/admin/reference-input";
import { FilterButton } from "@/components/admin/filter-form";
import { SearchInput } from "@/components/admin/search-input";

import { DataImportButton } from "../dataImport/DataImportButton";
import {
  canExportData,
  hasSalesRole,
  isSalesHead,
} from "../providers/commons/canAccess";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { TopToolbar } from "../layout/TopToolbar";
import { AccountManagerInput } from "../sales/AccountManagerInput";
import { DealArchivedList } from "./DealArchivedList";
import { DealCreate } from "./DealCreate";
import { DealEdit } from "./DealEdit";
import { DealEmpty } from "./DealEmpty";
import { DealListContent } from "./DealListContent";
import { DealShow } from "./DealShow";
import { OfficeFilterInput } from "../offices/OfficeFilterInput";
import { OnlyMineInput } from "./OnlyMineInput";

const DealList = () => {
  const { identity } = useGetIdentity();
  const { dealCategories } = useConfigurationContext();
  const translate = useTranslate();
  const { canAccess: canAccessSalesList, isPending } = useCanAccess({
    resource: "sales",
    action: "list",
  });

  if (!identity) return null;

  const dealFilters = [
    <SearchInput source="q" alwaysOn />,
    <ReferenceInput source="company_id" reference="companies">
      <AutocompleteInput
        label={false}
        placeholder={translate("resources.deals.fields.company_id")}
      />
    </ReferenceInput>,
    <WrapperField
      source="categories@ov"
      label="resources.deals.fields.categories"
    >
      <AutocompleteArrayInput
        source="categories@ov"
        label={false}
        placeholder={translate("resources.deals.fields.categories")}
        // deals having any of the selected categories
        parse={(values: string[]) =>
          values?.length
            ? `{${values.map((value) => `"${value}"`).join(",")}}`
            : undefined
        }
        format={(value?: string) => value?.match(/[^{}",]+/g) ?? []}
        choices={dealCategories}
        optionText="label"
        optionValue="value"
      />
    </WrapperField>,
    ...(isPending
      ? []
      : [
          canAccessSalesList || isSalesHead(identity.roles) ? (
            <AccountManagerInput source="sales_id" alwaysOn />
          ) : (
            <OnlyMineInput source="sales_id" alwaysOn />
          ),
          <OfficeFilterInput source="office_id" alwaysOn />,
        ]),
  ];

  return (
    <List
      // The columns of the board load their own pages: this query only carries the filters
      perPage={1}
      filter={{ "archived_at@is": null }}
      title={false}
      sort={{ field: "index", order: "DESC" }}
      filters={dealFilters}
      inlineToolbar
      actions={<DealActions />}
      pagination={null}
    >
      <DealLayout />
    </List>
  );
};

const DealLayout = () => {
  const location = useLocation();
  const matchCreate = matchPath("/deals/create", location.pathname);
  const matchShow = matchPath("/deals/:id/show", location.pathname);
  const matchEdit = matchPath("/deals/:id", location.pathname);

  const { data, isPending, filterValues } = useListContext();
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return null;
  if (!data?.length && !hasFilters)
    return (
      <>
        <DealEmpty>
          <DealShow open={!!matchShow} id={matchShow?.params.id} />
          <DealArchivedList />
        </DealEmpty>
      </>
    );

  return (
    <div className="w-full">
      <DealListContent />
      <DealArchivedList />
      <DealCreate open={!!matchCreate} />
      <DealEdit open={!!matchEdit && !matchCreate} id={matchEdit?.params.id} />
      <DealShow open={!!matchShow} id={matchShow?.params.id} />
    </div>
  );
};

const DealActions = () => {
  const { identity } = useGetIdentity();
  // Importing past deals writes straight into the won stage: only the sales head may do it
  const canImport = identity?.roles == null || isSalesHead(identity.roles);
  // A designer only works the design stages: no new requests, no export of the deals
  const canSell = hasSalesRole(identity?.roles);
  return (
    <TopToolbar className="shrink-0">
      <FilterButton />
      {canImport && canSell && <DataImportButton resource="deals" />}
      {canSell && canExportData(identity) && <ExportButton />}
      {canSell && (
        <CreateButton
          label="crm.board.new_request"
          variant="default"
          className="bg-green-600 text-white hover:bg-green-700 max-md:hidden"
        />
      )}
    </TopToolbar>
  );
};

/**
 *
 * Used so that label of filters can be inferred for the select display,
 * but not be displayed when showing the input.
 */
const WrapperField = ({ children }: InputProps & { children: ReactNode }) =>
  children;

export default DealList;
