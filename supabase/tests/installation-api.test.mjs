// Integration tests of the pickup, the urgency, the partial departure and the finish of a deal, against a real
// local Supabase.
//
//   npx supabase db reset --local && node --test supabase/tests/installation-api.test.mjs
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  RUN,
  SECRET,
  getDeal,
  rest,
  rpc,
  setRoles,
  setupUsers,
  users,
} from "./helpers.mjs";

// nobody = designer, m2 = installer, shop = typography, boss = signs
before(async () => {
  await setupUsers();
  await setRoles("nobody", ["designer"]);
  await setRoles("m2", ["installer"]);
});
after(async () => {
  await setRoles("nobody", []);
  await setRoles("m2", ["manager"]);
});

const move = (deal, to) =>
  rpc(users.m1.token, "transition_deal", {
    p_deal_id: deal.deal_id,
    p_expected_version: deal.version,
    p_to_stage: to,
  });

const orderDeal = async (name) => {
  const created = await rpc(users.m1.token, "create_manual_deal", {
    p_name: `${name} ${RUN}`,
    p_new_contact: { first_name: name },
    p_amount: 50000,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const res = await move(created.body, "order");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

const send = async (dealId, shop, name = "Позиция") => {
  const res = await rpc(users.m1.token, "send_to_workshop", {
    p_deal_id: dealId,
    p_shop: shop,
    p_product_name: name,
    p_reorder: true,
    p_install_date: shop === "typography" ? null : "2026-12-20",
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.order_id;
};

const ordersOf = async (dealId) =>
  (
    await rest(
      SECRET,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${dealId}&order=id`,
    )
  ).body;

const ready = async (token, orderId) => {
  const order = (
    await rest(SECRET, "GET", `/rest/v1/production_orders?id=eq.${orderId}`)
  ).body[0];
  const res = await rpc(token, "transition_production_order", {
    p_order_id: orderId,
    p_expected_version: order.version,
    p_to_stage: "ready",
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
};

const jobOf = async (token, dealId) =>
  (await rpc(token, "list_installation_jobs", {})).body.find(
    (job) => job.deal_id === dealId,
  );

const status = (token, dealId, to) =>
  rpc(token, "set_install_status", { p_deal_id: dealId, p_status: to });

const historyOf = async (dealId, event) =>
  (
    await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${dealId}&event=eq.${event}&order=id`,
    )
  ).body;

describe("the way a task reaches the customer", () => {
  it("mounts the wide format and the signs and hands the typography over, by default", async () => {
    const deal = await orderDeal("delivery");
    await send(deal.deal_id, "typography");
    await send(deal.deal_id, "wide-format");
    await send(deal.deal_id, "signs");

    const delivery = (await ordersOf(deal.deal_id)).map((o) => o.delivery);
    assert.deepEqual(delivery, ["pickup", "install", "install"]);
  });

  it("keeps a pickup task away from the installer, and a deal of pickup tasks off the board", async () => {
    const deal = await orderDeal("only pickup");
    const orderId = await send(deal.deal_id, "typography");
    await ready(users.shop.token, orderId);

    assert.equal(await jobOf(users.m2.token, deal.deal_id), undefined);
    const take = await status(users.m2.token, deal.deal_id, "planned");
    assert.equal(take.status, 422, "nothing to mount");

    const mixed = await orderDeal("mixed");
    const printId = await send(mixed.deal_id, "typography");
    await send(mixed.deal_id, "wide-format", "Баннер");
    const job = await jobOf(users.m2.token, mixed.deal_id);
    assert.deepEqual(
      job.orders.map((o) => o.shop),
      ["wide-format"],
      "the installer sees only what is mounted",
    );
    assert.ok(printId);
  });

  it("lets the manager change the way, with a record in the history, and nobody else", async () => {
    const deal = await orderDeal("change way");
    const orderId = await send(deal.deal_id, "wide-format");

    const refused = await rpc(users.shop.token, "set_order_delivery", {
      p_order_id: orderId,
      p_delivery: "pickup",
    });
    assert.equal(refused.status, 403);
    const installer = await rpc(users.m2.token, "set_order_delivery", {
      p_order_id: orderId,
      p_delivery: "pickup",
    });
    assert.equal(installer.status, 403);
    const invalid = await rpc(users.m1.token, "set_order_delivery", {
      p_order_id: orderId,
      p_delivery: "courier",
    });
    assert.equal(invalid.status, 422);

    const changed = await rpc(users.m1.token, "set_order_delivery", {
      p_order_id: orderId,
      p_delivery: "pickup",
    });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal(await jobOf(users.m2.token, deal.deal_id), undefined);
    assert.equal((await historyOf(deal.deal_id, "delivery")).length, 1);
    const again = await rpc(users.m1.token, "set_order_delivery", {
      p_order_id: orderId,
      p_delivery: "pickup",
    });
    assert.equal(again.body.replayed, true, "no second record");
    assert.equal((await historyOf(deal.deal_id, "delivery")).length, 1);
  });

  it("is handed over by the manager only when the pickup task is ready", async () => {
    const deal = await orderDeal("handover");
    const orderId = await send(deal.deal_id, "typography");
    const early = await rpc(users.m1.token, "mark_order_handed_over", {
      p_order_id: orderId,
    });
    assert.equal(early.status, 422);
    assert.match(JSON.stringify(early.body), /order_not_ready/);
    await ready(users.shop.token, orderId);

    const byShop = await rpc(users.shop.token, "mark_order_handed_over", {
      p_order_id: orderId,
    });
    assert.equal(byShop.status, 403, "the workshop does not hand over");
    const done = await rpc(users.m1.token, "mark_order_handed_over", {
      p_order_id: orderId,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.ok((await ordersOf(deal.deal_id))[0].handed_over_at);
    const twice = await rpc(users.m1.token, "mark_order_handed_over", {
      p_order_id: orderId,
    });
    assert.equal(twice.body.replayed, true);
    assert.equal((await historyOf(deal.deal_id, "handover")).length, 1);

    const mounted = await orderDeal("not a pickup");
    const wide = await send(mounted.deal_id, "wide-format");
    const wrong = await rpc(users.m1.token, "mark_order_handed_over", {
      p_order_id: wide,
    });
    assert.equal(wrong.status, 422);
    assert.match(JSON.stringify(wrong.body), /not_a_pickup/);
  });
});

describe("the urgent installation", () => {
  it("is set by the manager or the installer, shows who and when, and is kept in the history", async () => {
    const deal = await orderDeal("urgent");
    await send(deal.deal_id, "wide-format");

    const byShop = await rpc(users.shop.token, "set_install_urgent", {
      p_deal_id: deal.deal_id,
      p_urgent: true,
    });
    assert.equal(byShop.status, 403);
    const set = await rpc(users.m2.token, "set_install_urgent", {
      p_deal_id: deal.deal_id,
      p_urgent: true,
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    const job = await jobOf(users.m2.token, deal.deal_id);
    assert.equal(job.urgent, true);
    assert.ok(job.urgent_by && job.urgent_at);

    const off = await rpc(users.m1.token, "set_install_urgent", {
      p_deal_id: deal.deal_id,
      p_urgent: false,
    });
    assert.equal(off.status, 200);
    const log = await historyOf(deal.deal_id, "install_urgent");
    assert.equal(log.length, 2);
    assert.deepEqual(
      log.map((row) => row.changed_by),
      [users.m2.salesId, users.m1.salesId],
    );
  });

  it("puts the urgent jobs first in their column", async () => {
    const calm = await orderDeal("calm");
    await send(calm.deal_id, "wide-format");
    const hot = await orderDeal("hot");
    await send(hot.deal_id, "wide-format");
    await rpc(users.m1.token, "set_install_urgent", {
      p_deal_id: hot.deal_id,
      p_urgent: true,
    });
    const all = (await rpc(users.m2.token, "list_installation_jobs", {})).body;
    const toPlan = all.filter((j) => j.install_status === "to-plan");
    assert.ok(
      toPlan.findIndex((j) => j.deal_id === hot.deal_id) <
        toPlan.findIndex((j) => j.deal_id === calm.deal_id),
    );
  });

  it("cannot be written straight through the Data API", async () => {
    const deal = await orderDeal("urgent bypass");
    await send(deal.deal_id, "wide-format");
    const res = await rest(
      users.m1.token,
      "PATCH",
      `/rest/v1/deals?id=eq.${deal.deal_id}`,
      { install_urgent: true },
    );
    assert.ok(res.status >= 400, "the system field is read-only");
  });
});

describe("the full and the partial installation", () => {
  const kit = async (name) => {
    const deal = await orderDeal(name);
    const a = await send(deal.deal_id, "wide-format", "Баннер");
    const b = await send(deal.deal_id, "signs", "Вывеска");
    return { dealId: deal.deal_id, a, b };
  };

  it("finishes only when every item of the kit is ready", async () => {
    const { dealId, a, b } = await kit("full kit");
    // there is no wide-format employee in the test set: the manager moves that task
    await ready(users.m1.token, a);
    const taken = await status(users.m2.token, dealId, "planned");
    assert.equal(taken.status, 200, JSON.stringify(taken.body));

    const early = await status(users.m2.token, dealId, "done");
    assert.equal(early.status, 422);
    assert.match(JSON.stringify(early.body), /install_items_not_ready/);

    await ready(users.boss.token, b);
    const done = await status(users.m2.token, dealId, "done");
    assert.equal(done.status, 200, JSON.stringify(done.body));
  });

  it("allows a departure with the ready items when the manager confirms it with a reason and the items", async () => {
    const { dealId, a, b } = await kit("partial");
    await ready(users.m1.token, a);
    await status(users.m2.token, dealId, "planned");

    const asInstaller = await rpc(users.m2.token, "confirm_partial_departure", {
      p_deal_id: dealId,
      p_order_ids: [a],
      p_reason: "Клиент ждёт",
    });
    assert.equal(asInstaller.status, 403, "only the sales people confirm");
    const noReason = await rpc(users.m1.token, "confirm_partial_departure", {
      p_deal_id: dealId,
      p_order_ids: [a],
      p_reason: "  ",
    });
    assert.equal(noReason.status, 422);
    const noItems = await rpc(users.m1.token, "confirm_partial_departure", {
      p_deal_id: dealId,
      p_order_ids: [],
      p_reason: "Клиент ждёт",
    });
    assert.equal(noItems.status, 422);
    const notReady = await rpc(users.m1.token, "confirm_partial_departure", {
      p_deal_id: dealId,
      p_order_ids: [b],
      p_reason: "Клиент ждёт",
    });
    assert.equal(notReady.status, 422, "an item that is not ready cannot go");
    assert.match(JSON.stringify(notReady.body), /invalid_items/);

    const ok = await rpc(users.m1.token, "confirm_partial_departure", {
      p_deal_id: dealId,
      p_order_ids: [a],
      p_reason: "Клиент ждёт",
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const job = await jobOf(users.m2.token, dealId);
    assert.equal(job.departures.length, 1);
    assert.deepEqual(job.departures[0].order_ids, [a]);
    assert.equal(job.departures[0].reason, "Клиент ждёт");
    assert.equal(job.install_status, "planned", "the job is not finished");
    assert.equal((await historyOf(dealId, "partial_departure")).length, 1);

    const still = await status(users.m2.token, dealId, "done");
    assert.equal(still.status, 422, "the remainder keeps the job open");
  });

  it("is not a partial departure when nothing stays behind", async () => {
    const { dealId, a, b } = await kit("nothing left");
    await ready(users.m1.token, a);
    await ready(users.boss.token, b);
    await status(users.m2.token, dealId, "planned");
    const res = await rpc(users.m1.token, "confirm_partial_departure", {
      p_deal_id: dealId,
      p_order_ids: [a, b],
      p_reason: "Всё готово",
    });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body), /no_remainder/);
  });

  it("opens a finished job again when a new item to mount is sent", async () => {
    const { dealId, a, b } = await kit("late item");
    await ready(users.m1.token, a);
    await ready(users.boss.token, b);
    await status(users.m2.token, dealId, "planned");
    assert.equal((await status(users.m2.token, dealId, "done")).status, 200);

    await send(dealId, "signs", "Ещё одна вывеска");
    const reopened = await getDeal(dealId);
    assert.equal(reopened.install_status, "to-plan");
    assert.equal(reopened.installer_id, null);
  });
});

describe("the date of the installation", () => {
  it("is changed by the installer who took the job, and the history keeps the old and the new value", async () => {
    const deal = await orderDeal("date");
    const orderId = await send(deal.deal_id, "wide-format");
    await ready(users.m1.token, orderId);
    const first = "2027-01-20T07:00:00Z";
    const second = "2027-01-22T09:30:00Z";

    const early = await rpc(users.m2.token, "set_install_date", {
      p_deal_id: deal.deal_id,
      p_planned_at: first,
    });
    assert.equal(early.status, 422, "the job is not taken yet");
    const taken = await rpc(users.m2.token, "set_install_status", {
      p_deal_id: deal.deal_id,
      p_status: "planned",
      p_planned_at: first,
    });
    assert.equal(taken.status, 200, JSON.stringify(taken.body));

    const moved = await rpc(users.m2.token, "set_install_date", {
      p_deal_id: deal.deal_id,
      p_planned_at: second,
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(
      new Date((await getDeal(deal.deal_id)).install_planned_at).toISOString(),
      "2027-01-22T09:30:00.000Z",
    );
    const log = (await historyOf(deal.deal_id, "install_status")).map(
      (row) => row.reason,
    );
    assert.match(log.at(-1), /20\.01\.2027 10:00.*22\.01\.2027 12:30/);

    const byShop = await rpc(users.shop.token, "set_install_date", {
      p_deal_id: deal.deal_id,
      p_planned_at: first,
    });
    assert.equal(byShop.status, 403);
  });
});

describe("the finish of a deal by the manager", () => {
  const finish = async (dealId) =>
    rpc(users.m1.token, "transition_deal", {
      p_deal_id: dealId,
      p_expected_version: (await getDeal(dealId)).version,
      p_to_stage: "won",
    });
  const pay = (dealId, amount) =>
    rpc(users.m1.token, "register_payment", {
      p_deal_id: dealId,
      p_kind: "payment",
      p_amount: amount,
    });

  it("needs the full payment, the finished installation and the handed over pickup", async () => {
    const deal = await orderDeal("finish");
    const print = await send(deal.deal_id, "typography", "Листовки");
    const banner = await send(deal.deal_id, "wide-format", "Баннер");
    await ready(users.shop.token, print);
    await ready(users.m1.token, banner);

    const unpaid = await finish(deal.deal_id);
    assert.equal(unpaid.status, 422);
    assert.match(JSON.stringify(unpaid.body), /won_requires_full_payment/);
    assert.equal((await pay(deal.deal_id, 20000)).status, 200);
    const part = await finish(deal.deal_id);
    assert.match(JSON.stringify(part.body), /won_requires_full_payment/);
    assert.equal((await pay(deal.deal_id, 30000)).status, 200);

    const notMounted = await finish(deal.deal_id);
    assert.equal(notMounted.status, 422);
    assert.match(JSON.stringify(notMounted.body), /won_requires_installation/);
    await status(users.m2.token, deal.deal_id, "planned");
    await status(users.m2.token, deal.deal_id, "done");

    const notHanded = await finish(deal.deal_id);
    assert.equal(notHanded.status, 422);
    assert.match(JSON.stringify(notHanded.body), /won_requires_handover/);
    await rpc(users.m1.token, "mark_order_handed_over", { p_order_id: print });

    const designer = await rpc(users.nobody.token, "transition_deal", {
      p_deal_id: deal.deal_id,
      p_expected_version: (await getDeal(deal.deal_id)).version,
      p_to_stage: "won",
    });
    assert.equal(designer.status, 403, "only the sales people finish");
    const won = await finish(deal.deal_id);
    assert.equal(won.status, 200, JSON.stringify(won.body));
    assert.equal((await getDeal(deal.deal_id)).stage, "won");
  });

  it("refuses a deal without an amount: the payment cannot be checked", async () => {
    const created = await rpc(users.m1.token, "create_manual_deal", {
      p_name: `no amount ${RUN}`,
      p_new_contact: { first_name: "noamount" },
    });
    const ordered = await move(created.body, "order");
    const orderId = await send(ordered.body.deal_id, "typography");
    await ready(users.shop.token, orderId);
    await rpc(users.m1.token, "mark_order_handed_over", {
      p_order_id: orderId,
    });
    const res = await finish(ordered.body.deal_id);
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body), /won_requires_full_payment/);
  });
});

describe("the installation date", () => {
  const sendRaw = (dealId, shop, extra = {}) =>
    rpc(users.m1.token, "send_to_workshop", {
      p_deal_id: dealId,
      p_shop: shop,
      p_product_name: "Вывеска",
      ...extra,
    });

  it("requires an approximate date for the wide format and the signs, none for the typography", async () => {
    const deal = await orderDeal("date required");

    const noDate = await sendRaw(deal.deal_id, "signs");
    assert.equal(noDate.status, 422);
    assert.match(JSON.stringify(noDate.body), /install_date_required/);

    const typography = await sendRaw(deal.deal_id, "typography");
    assert.equal(typography.status, 200, JSON.stringify(typography.body));

    const withDate = await sendRaw(deal.deal_id, "signs", {
      p_install_date: "2026-12-20",
    });
    assert.equal(withDate.status, 200, JSON.stringify(withDate.body));
    assert.equal((await getDeal(deal.deal_id)).install_date, "2026-12-20");
  });

  it("does not ask the date again once the installation date of the deal is agreed", async () => {
    const deal = await orderDeal("date known");
    const info = await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_date: "2026-12-22",
      p_time: "14:30",
    });
    assert.equal(info.status, 200, JSON.stringify(info.body));

    const res = await sendRaw(deal.deal_id, "wide-format");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const stored = await getDeal(deal.deal_id);
    assert.equal(stored.install_date, "2026-12-22");
    assert.equal(stored.install_time, "14:30:00");
  });

  it("keeps the date and the hour of the installation, drops the hour when the date is cleared, refuses a silly year", async () => {
    const deal = await orderDeal("date edit");
    await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_date: "2026-12-22",
      p_time: "09:00",
    });
    const cleared = await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_time: "09:00",
    });
    assert.equal(cleared.status, 200);
    const stored = await getDeal(deal.deal_id);
    assert.equal(stored.install_date, null);
    assert.equal(stored.install_time, null);

    const silly = await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_date: "1900-01-01",
    });
    assert.equal(silly.status, 422);
    assert.match(JSON.stringify(silly.body), /invalid_date/);
  });

  it("does not let a client write the date directly", async () => {
    const deal = await orderDeal("date direct");
    const res = await rest(
      users.m1.token,
      "PATCH",
      `/rest/v1/deals?id=eq.${deal.deal_id}`,
      { install_date: "2026-12-30" },
    );
    assert.ok([403, 400].includes(res.status), JSON.stringify(res.body));
    assert.equal((await getDeal(deal.deal_id)).install_date, null);
  });
});

describe("the summary of the deals by stage", () => {
  it("counts the open deals of a stage and sums their amount", async () => {
    const before = await rpc(users.m1.token, "deals_stage_summary", {});
    assert.equal(before.status, 200, JSON.stringify(before.body));
    const row = (rows, stage) =>
      rows.find((entry) => entry.stage === stage) ?? { count: 0, amount: 0 };

    await orderDeal("summary");
    const after = await rpc(users.m1.token, "deals_stage_summary", {});

    assert.equal(
      row(after.body, "order").count,
      row(before.body, "order").count + 1,
    );
    assert.equal(
      Number(row(after.body, "order").amount),
      Number(row(before.body, "order").amount) + 50000,
    );
  });
});

describe("the message of the finished installation", () => {
  it("tells the responsible manager on the screen when the installer presses done", async () => {
    const deal = await orderDeal("install notice");
    const orderId = await send(deal.deal_id, "signs");
    await ready(users.boss.token, orderId);
    await status(users.m2.token, deal.deal_id, "planned");

    const done = await status(users.m2.token, deal.deal_id, "done");
    assert.equal(done.status, 200, JSON.stringify(done.body));

    const notices = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/notification_events?deal_id=eq.${deal.deal_id}&kind=eq.install_done`,
      )
    ).body;
    assert.equal(notices.length, 1);
    assert.equal(notices[0].recipient_sales_id, users.m1.salesId);
  });
});

describe("the automatic call task", () => {
  it("comes due a day after the deal was taken to work", async () => {
    const created = await rpc(users.m1.token, "create_manual_deal", {
      p_name: `call task ${RUN}`,
      p_new_contact: { first_name: "calltask" },
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));

    const tasks = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/tasks?deal_id=eq.${created.body.deal_id}&type=eq.first-contact`,
      )
    ).body;
    assert.equal(tasks.length, 1);
    const hours = (new Date(tasks[0].due_date) - Date.now()) / 3_600_000;
    assert.ok(hours > 23 && hours <= 24, `due in ${hours} hours`);
  });
});
