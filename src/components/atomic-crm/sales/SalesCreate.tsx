import { useMutation } from "@tanstack/react-query";
import {
  CanAccess,
  Navigate,
  useDataProvider,
  useGetIdentity,
  useNotify,
  useRedirect,
  useTranslate,
} from "ra-core";
import type { SubmitHandler } from "react-hook-form";
import { SimpleForm } from "@/components/admin/simple-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import type { CrmDataProvider } from "../providers/types";
import type { SalesFormData, StaffRole } from "../types";
import { getSalesErrorNotification } from "./salesErrorNotification";
import { SalesInputs } from "./SalesInputs";
import { StaffOfficeInput } from "./StaffOfficeInput";
import { StaffRolesInput } from "./StaffRolesInput";

type SalesCreateFormData = SalesFormData & {
  roles?: StaffRole[];
  office_id?: number | null;
};

export function SalesCreate() {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const translate = useTranslate();
  const redirect = useRedirect();
  const { identity } = useGetIdentity();

  const { mutate } = useMutation({
    mutationKey: ["signup"],
    mutationFn: async ({ roles, office_id, ...data }: SalesCreateFormData) => {
      const sale = await dataProvider.salesCreate(data);
      // The head of an office adds people to their own office, the server puts them there
      if (identity?.administrator && office_id != null) {
        await dataProvider.setStaffOffice(sale.id, office_id);
      }
      if (roles && roles.length > 0) {
        await dataProvider.setStaffRoles(sale.id, roles);
      }
      return sale;
    },
    onSuccess: () => {
      notify("resources.sales.create.success", {
        messageArgs: {
          _: "User created. They will soon receive an email to set their password.",
        },
      });
      redirect("/sales");
    },
    onError: (error) => {
      const { message, args } = getSalesErrorNotification(
        error,
        error.message ||
          translate("resources.sales.create.error", {
            _: "An error occurred while creating the user.",
          }),
      );
      notify(message, { type: "error", messageArgs: args });
    },
  });
  const onSubmit: SubmitHandler<SalesCreateFormData> = async (data) => {
    mutate(data);
  };

  return (
    <CanAccess
      resource="sales"
      action="create"
      accessDenied={<Navigate to="/access-denied" />}
    >
      <div className="max-w-lg w-full mx-auto mt-8">
        <Card>
          <CardHeader>
            <CardTitle>
              {translate("resources.sales.create.title", {
                _: "Create a new user",
              })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <SimpleForm onSubmit={onSubmit as SubmitHandler<any>}>
              <SalesInputs />
              {identity?.administrator && <StaffOfficeInput />}
              <StaffRolesInput />
            </SimpleForm>
          </CardContent>
        </Card>
      </div>
    </CanAccess>
  );
}
