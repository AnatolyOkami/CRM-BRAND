import { DragDropContext, type OnDragEndResponder } from "@hello-pangea/dnd";
import {
  useDataProvider,
  useGetIdentity,
  useGetList,
  useListContext,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useCallback, useRef, useState } from "react";

import {
  canSeeInstallation,
  hasDesignerRole,
  hasSalesRole,
  isSalesHead,
} from "../providers/commons/canAccess";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { InstallColumn } from "../installation/InstallColumn";
import { jobsOf, parseInstallDroppableId } from "../installation/installJobs";
import { StageSummary } from "./StageSummary";
import { useInstallActions } from "../installation/useInstallActions";
import { useInstallationJobs } from "../installation/useInstallation";
import { OrderDialog } from "../production/OrderDialog";
import { useOrderCommands } from "../production/useOrderCommands";
import type { CrmDataProvider } from "../providers/types";
import type { Deal, ProductionOrder } from "../types";
import { ShopTaskColumn } from "../workshops/ShopTaskColumn";
import { canMoveShopTask, parseShopDroppableId } from "../workshops/shops";
import { getNeighborId } from "./boardUtils";
import { BoardScroller } from "./BoardScroller";
import { getVisibleGroups, type BoardGroup } from "./boardLayout";
import { DealColumn } from "./DealColumn";
import { findDealLabel } from "./dealUtils";
import { useDealBoardCommands } from "./useDealBoardCommands";

/**
 * The single board, from the lead to the installation. Every column loads its own page of cards, so a
 * long queue never hides behind the first hundred cards; every move is one server command. The deal
 * columns come from the deals, the workshop columns from the tasks of the workshops.
 */
export const UnifiedBoard = ({
  filterValues,
}: {
  filterValues: Record<string, unknown>;
}) => {
  const { dealStages } = useConfigurationContext();
  const { identity } = useGetIdentity();
  const orderCommands = useOrderCommands();
  const [openedOrder, setOpenedOrder] = useState<ProductionOrder | null>(null);
  const commands = useDealBoardCommands();
  // The installation columns show the jobs of the installers, with the same buttons and the same drag
  const showInstall = canSeeInstallation(identity?.roles);
  const { data: installJobs = [] } = useInstallationJobs(showInstall);
  const installActions = useInstallActions();

  // Old deals that signed a contract in the first pipeline: their column exists while they wait
  const { total: legacyTotal } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter: { stage: "contract-signed", "archived_at@is": null },
  });
  const translate = useTranslate();
  const stageLabel = (stage: string) =>
    findDealLabel(dealStages, stage) ?? stage;
  const visible = getVisibleGroups(identity?.roles);
  const groups: BoardGroup[] =
    (legacyTotal ?? 0) > 0
      ? visible.map((group) =>
          group.id === "sales"
            ? {
                ...group,
                columns: [
                  ...group.columns,
                  {
                    id: "contract-signed",
                    kind: "stage" as const,
                    stage: "contract-signed",
                  },
                ],
              }
            : group,
        )
      : visible;

  // The cards each column currently shows, read when a card is dropped
  const columns = useRef<Record<string, Deal[]>>({});
  const onData = useCallback((stage: string, deals: Deal[]) => {
    columns.current[stage] = deals;
  }, []);

  const viewer = {
    salesId: identity?.id,
    isHead: isSalesHead(identity?.roles),
    canSell: hasSalesRole(identity?.roles),
    canDesign: hasDesignerRole(identity?.roles),
  };

  // The tasks each workshop column currently shows
  const orderColumns = useRef<Record<string, ProductionOrder[]>>({});
  const onOrderData = useCallback((id: string, orders: ProductionOrder[]) => {
    orderColumns.current[id] = orders;
  }, []);

  const dataProvider = useDataProvider<CrmDataProvider>();
  const finishFromInstallation = async (dealId: Identifier) => {
    const { data: deal } = await dataProvider.getOne<Deal>("deals", {
      id: dealId,
    });
    commands.moveDeal(deal, "won");
  };

  const onDragEnd: OnDragEndResponder = (result) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;

    // A job of the installation moves between the columns of the installation
    const fromInstall = parseInstallDroppableId(source.droppableId);
    if (fromInstall) {
      const toInstall = parseInstallDroppableId(destination.droppableId);
      const job = installJobs.find(
        (candidate) => `install-${candidate.deal_id}` === draggableId,
      );
      if (job && toInstall && toInstall !== fromInstall) {
        installActions.requestMove(job, toInstall);
      } else if (
        job &&
        fromInstall === "done" &&
        destination.droppableId === "won" &&
        viewer.canSell
      ) {
        // The manager drops the finished installation into "completed": the whole deal is finished
        void finishFromInstallation(job.deal_id);
      }
      return;
    }
    if (parseInstallDroppableId(destination.droppableId)) return;

    // A task of a workshop moves inside the pair of columns of its own workshop
    const fromShop = parseShopDroppableId(source.droppableId);
    if (fromShop) {
      const toShop = parseShopDroppableId(destination.droppableId);
      const order = orderColumns.current[source.droppableId]?.find(
        (candidate) => `order-${candidate.id}` === draggableId,
      );
      if (order && toShop && toShop.shop === fromShop.shop) {
        void orderCommands.moveOrder(order, toShop.stage);
      }
      return;
    }
    // A deal card never goes to a workshop column: the workshops get tasks through the sending
    if (parseShopDroppableId(destination.droppableId)) return;

    const deal = columns.current[source.droppableId]?.find(
      (candidate) => String(candidate.id) === draggableId,
    );
    if (!deal) return;

    const toStage = destination.droppableId;
    const sameColumn = toStage === source.droppableId;
    if (sameColumn && destination.index === source.index) return;

    commands.moveDeal(deal, toStage, {
      sameColumnReorder: sameColumn,
      beforeDealId: getNeighborId(
        columns.current[toStage] ?? [],
        deal.id,
        destination.index,
      ),
    });
  };

  return (
    <>
      {viewer.canSell && <StageSummary />}
      <DragDropContext onDragEnd={onDragEnd}>
        <BoardScroller
          groups={groups.map((group) => ({
            id: group.id,
            label: translate(group.labelKey),
          }))}
        >
          {groups.map((group) => (
            <section
              key={group.id}
              data-board-group={group.id}
              aria-label={translate(group.labelKey)}
              data-direction={group.id}
              className="flex shrink-0 flex-col gap-2 rounded-xl border border-[var(--dir-border)] bg-[var(--dir-bg)] px-3 pb-2 pt-2"
            >
              <h2 className="text-center text-sm font-semibold uppercase tracking-wide text-[var(--dir-ink)]">
                {translate(group.labelKey)}
              </h2>
              <div className="flex gap-3">
                {group.columns.map((column) =>
                  column.kind === "stage" ? (
                    <DealColumn
                      key={column.id}
                      stage={column.stage}
                      label={stageLabel(column.stage)}
                      filterValues={filterValues}
                      commands={commands}
                      viewer={viewer}
                      onData={onData}
                    />
                  ) : column.kind === "shop" ? (
                    <ShopTaskColumn
                      key={column.id}
                      shop={column.shop}
                      stage={column.stage}
                      label={translate(column.labelKey)}
                      canMove={canMoveShopTask(identity?.roles, column.shop)}
                      onData={onOrderData}
                      onOpen={setOpenedOrder}
                    />
                  ) : parseInstallDroppableId(column.id) ? (
                    <InstallColumn
                      key={column.id}
                      status={parseInstallDroppableId(column.id)!}
                      label={translate(column.labelKey)}
                      jobs={jobsOf(
                        installJobs,
                        parseInstallDroppableId(column.id)!,
                      )}
                      canAct={showInstall}
                      canManage={viewer.canSell}
                      actions={installActions}
                    />
                  ) : (
                    <CardColumn
                      key={column.id}
                      label={translate(column.labelKey)}
                    />
                  ),
                )}
              </div>
            </section>
          ))}
        </BoardScroller>
      </DragDropContext>
      {commands.lostDialog}
      {installActions.dialogs}
      <OrderDialog
        order={openedOrder}
        canOpenDeal={viewer.canSell}
        onClose={() => setOpenedOrder(null)}
      />
    </>
  );
};

/** The board of the sales section: the filters of the list apply to its deal columns. */
export const DealListContent = () => {
  const { filterValues } = useListContext();
  return <UnifiedBoard filterValues={filterValues} />;
};

/** A column of the cards of a workshop or of the installation: they come with the next stages of the work. */
const CardColumn = ({ label }: { label: string }) => (
  <div className="flex w-72 shrink-0 flex-col pb-8">
    <div className="flex flex-col items-center">
      <h3 className="text-base font-medium">
        {label}
        <span className="ml-2 text-sm font-normal text-muted-foreground">
          0
        </span>
      </h3>
      <p className="text-sm text-muted-foreground"> </p>
    </div>
    <div className="mt-2 min-h-24 rounded-2xl border border-dashed" />
  </div>
);
