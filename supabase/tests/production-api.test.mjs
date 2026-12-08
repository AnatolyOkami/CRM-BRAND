// Integration tests of the production handoff, the workshop board and the ready notification
// against a real local Supabase. See sales-api.test.mjs for how to start it.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import {
  API,
  offices,
  PUB,
  RUN,
  SECRET,
  getDeal,
  rest,
  rpc,
  setupUsers,
  users,
} from "./helpers.mjs";

before(setupUsers);

// A deal of the manager m1 that has reached the stage "order"
const orderDeal = async (name, owner = "m1") => {
  const created = await rpc(users[owner].token, "create_manual_deal", {
    p_name: name,
    p_office_id: offices.brend,
    p_new_contact: { first_name: name, last_name: "Клиентов" },
    p_amount: 100000,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  let signed = created.body;
  for (const to of ["processing", "order"]) {
    const moved = await rpc(users[owner].token, "transition_deal", {
      p_deal_id: signed.deal_id,
      p_expected_version: signed.version,
      p_to_stage: to,
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    signed = moved.body;
  }
  return signed;
};

const upload = async (token, path, content = "print file") => {
  const res = await fetch(`${API}/storage/v1/object/order-files/${path}`, {
    method: "POST",
    headers: {
      apikey: PUB,
      Authorization: `Bearer ${token}`,
      "Content-Type": "text/plain",
    },
    body: content,
  });
  return { status: res.status, body: await res.text() };
};

const download = (token, path) =>
  fetch(`${API}/storage/v1/object/authenticated/order-files/${path}`, {
    headers: { apikey: PUB, Authorization: `Bearer ${token}` },
  });

const inDays = (days) => new Date(Date.now() + days * 86400_000).toISOString();

// Sends a part of the deal to a workshop; an unpaid deal needs the moment of the task "get the payment"
const sendTo = (token, dealId, shop, extra = {}) =>
  rpc(token, "send_to_workshop", {
    p_deal_id: dealId,
    p_shop: shop,
    p_product_name: "Баннер 3×6",
    p_instructions: "Люверсы по периметру",
    p_payment_due_at: inDays(3),
    p_install_date: shop === "typography" ? null : "2026-12-20",
    ...extra,
  });

const handoff = (token, deal, extra = {}) =>
  sendTo(token, deal.deal_id, "typography", extra);

const getOrder = async (dealId, shop = "typography") =>
  (
    await rest(
      SECRET,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${dealId}&shop=eq.${shop}&order=sequence`,
    )
  ).body[0];

// A deal agreed with the customer and sent to the typography: returns the ids
const orderInWorkshop = async (name, extra = {}) => {
  const deal = await orderDeal(name);
  const res = await handoff(users.m1.token, deal, extra);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { dealId: deal.deal_id, orderId: res.body.order_id };
};

const moveOrder = (token, orderId, toStage, version, key) =>
  rpc(token, "transition_production_order", {
    p_order_id: orderId,
    p_expected_version: version,
    p_to_stage: toStage,
    p_request_key: key ?? null,
  });

// What a manager does before the finish of a deal: takes the full payment, hands the pickup tasks over and gets the
// installation done (the installer's part is done by the sales people here)
const settleDeal = async (dealId) => {
  const row = await getDeal(dealId);
  const paid = await rest(
    SECRET,
    "GET",
    `/rest/v1/deal_payments?deal_id=eq.${dealId}&select=kind,amount`,
  );
  const sum = paid.body.reduce(
    (acc, p) => acc + (p.kind === "refund" ? -p.amount : p.amount),
    0,
  );
  if (sum < row.amount) {
    const pay = await rpc(users.m1.token, "register_payment", {
      p_deal_id: dealId,
      p_kind: "payment",
      p_amount: row.amount - sum,
    });
    assert.equal(pay.status, 200, JSON.stringify(pay.body));
  }
  const orders = (
    await rest(SECRET, "GET", `/rest/v1/production_orders?deal_id=eq.${dealId}`)
  ).body;
  for (const order of orders.filter((o) => o.delivery === "pickup")) {
    const res = await rpc(users.m1.token, "mark_order_handed_over", {
      p_order_id: order.id,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  if (orders.some((o) => o.delivery === "install")) {
    for (const status of ["planned", "done"]) {
      const res = await rpc(users.m1.token, "set_install_status", {
        p_deal_id: dealId,
        p_status: status,
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
  }
};

const notificationsOf = async (orderId) =>
  (
    await rest(
      SECRET,
      "GET",
      `/rest/v1/notification_events?order_id=eq.${orderId}&order=id`,
    )
  ).body;

describe("the order stage", () => {
  it("is entered from processing and keeps the owner", async () => {
    const deal = await orderDeal("order stage");
    const row = await getDeal(deal.deal_id);
    assert.equal(row.stage, "order");
    assert.equal(row.sales_id, users.m1.salesId);
  });

  it("does not let a deal enter a retired stage", async () => {
    const created = await rpc(users.m1.token, "create_manual_deal", {
      p_name: "retired stage",
      p_new_contact: { first_name: "R" },
    });
    for (const to of [
      "contract-signed",
      "to-contact",
      "contacted",
      "in-work",
    ]) {
      const res = await rpc(users.m1.token, "transition_deal", {
        p_deal_id: created.body.deal_id,
        p_expected_version: created.body.version,
        p_to_stage: to,
      });
      assert.equal(res.status, 422, to);
      assert.match(JSON.stringify(res.body), /invalid_stage/);
    }
  });

  it('has no stage "sent to production": a plain stage change to it is refused', async () => {
    const deal = await orderDeal("plain move");
    const res = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: deal.deal_id,
      p_expected_version: deal.version,
      p_to_stage: "sent-to-production",
    });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body), /invalid_stage/);
  });
});

describe("send_to_workshop", () => {
  it("creates a task with files, links and the number from the accounting system, and marks the card", async () => {
    const deal = await orderDeal("with materials");
    const path = `${deal.deal_id}/${RUN}-layout.txt`;
    assert.equal((await upload(users.m1.token, path)).status, 200);

    const res = await handoff(users.m1.token, deal, {
      p_due_date: "2026-12-24",
      p_one_c_number: "1С-00412",
      p_files: [{ path, name: "layout.txt", size: 10, type: "text/plain" }],
      p_links: [{ url: "https://drive.example.com/maket", label: "Макет" }],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.stage, "in-progress");
    assert.equal(res.body.shop, "typography");
    assert.equal(res.body.sequence, 1);

    const order = await getOrder(deal.deal_id);
    assert.equal(order.product_name, "Баннер 3×6");
    assert.equal(order.instructions, "Люверсы по периметру");
    assert.equal(order.due_date, "2026-12-24");
    assert.equal(order.one_c_number, "1С-00412");
    assert.equal(order.files_count, 1);
    assert.equal(order.links_count, 1);
    assert.equal(order.customer_name, "with materials Клиентов");

    const materials = await rest(
      SECRET,
      "GET",
      `/rest/v1/production_order_materials?order_id=eq.${order.id}&order=id`,
    );
    assert.deepEqual(
      materials.body.map((m) => [m.kind, m.label ?? m.file_name]),
      [
        ["file", "layout.txt"],
        ["link", "Макет"],
      ],
    );
    const marked = await getDeal(deal.deal_id);
    assert.equal(marked.stage, "order", "the card does not move");
    assert.ok(marked.sent_to_production_at, "the card is marked as sent");
    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/order_stage_history?order_id=eq.${order.id}`,
    );
    assert.deepEqual(
      history.body.map((h) => [h.event, h.to_stage]),
      [["created", "in-progress"]],
    );
  });

  it("accepts a task of every workshop without any file: the workshops have other sources too", async () => {
    const deal = await orderDeal("no materials");
    for (const shop of ["typography", "wide-format", "signs"]) {
      const res = await sendTo(users.m1.token, deal.deal_id, shop);
      assert.equal(res.status, 200, `${shop}: ${JSON.stringify(res.body)}`);
      const order = await getOrder(deal.deal_id, shop);
      assert.equal(order.files_count, 0, shop);
    }
  });

  it("sends the parts to the workshops separately: each gets its own copy with its own files", async () => {
    const deal = await orderDeal("three workshops");
    const ids = {};
    for (const shop of ["signs", "wide-format", "typography"]) {
      const path = `${deal.deal_id}/${RUN}-${shop}.txt`;
      await upload(users.m1.token, path, `file of ${shop}`);
      const res = await sendTo(users.m1.token, deal.deal_id, shop, {
        p_product_name: `Изделие ${shop}`,
        p_files: [{ path, name: `${shop}.txt` }],
      });
      assert.equal(res.status, 200, `${shop}: ${JSON.stringify(res.body)}`);
      ids[shop] = res.body.order_id;
    }
    assert.equal(new Set(Object.values(ids)).size, 3);
    const orders = await rest(
      SECRET,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${deal.deal_id}&order=id`,
    );
    assert.deepEqual(
      orders.body.map((o) => o.shop),
      ["signs", "wide-format", "typography"],
    );
    // one deal, one card: the workshops do not multiply it
    assert.equal(
      (await rest(SECRET, "GET", `/rest/v1/deals?id=eq.${deal.deal_id}`)).body
        .length,
      1,
    );
    const finance = await rest(
      users.m1.token,
      "GET",
      `/rest/v1/deals_finance?id=eq.${deal.deal_id}`,
    );
    assert.equal(finance.body.length, 1);
    assert.equal(finance.body[0].orders_total, 3);
    assert.equal(finance.body[0].orders_ready, 0);
  });

  it("returns the same task for a repeated and for a concurrent request, and adds a re-order only on demand", async () => {
    const deal = await orderDeal("twice");
    const key = `send-${RUN}`;
    const [a, b, c] = await Promise.all([
      handoff(users.m1.token, deal, { p_request_key: key }),
      handoff(users.m1.token, deal, { p_request_key: key }),
      handoff(users.m1.token, deal, { p_request_key: `${key}-other` }),
    ]);
    for (const res of [a, b, c]) {
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
    assert.equal(a.body.order_id, b.body.order_id);
    assert.equal(a.body.order_id, c.body.order_id);
    const orders = await rest(
      SECRET,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${deal.deal_id}`,
    );
    assert.equal(orders.body.length, 1);
    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${deal.deal_id}&event=eq.handoff`,
    );
    assert.equal(history.body.length, 1);

    const extra = await handoff(users.m1.token, deal, {
      p_reorder: true,
      p_product_name: "Дозаказ: ещё 100 визиток",
    });
    assert.equal(extra.status, 200, JSON.stringify(extra.body));
    assert.equal(extra.body.sequence, 2);
    assert.notEqual(extra.body.order_id, a.body.order_id);
    const after = await rest(
      SECRET,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${deal.deal_id}&order=sequence`,
    );
    assert.deepEqual(
      after.body.map((o) => o.sequence),
      [1, 2],
    );
  });

  it("validates the request", async () => {
    const deal = await orderDeal("validation");
    const noName = await handoff(users.m1.token, deal, { p_product_name: " " });
    assert.equal(noName.status, 422);
    const badLink = await handoff(users.m1.token, deal, {
      p_links: [{ url: "ftp://example.com/file", label: "x" }],
    });
    assert.equal(badLink.status, 422);
    assert.match(JSON.stringify(badLink.body), /invalid_link/);
    const missingFile = await handoff(users.m1.token, deal, {
      p_files: [{ path: `${deal.deal_id}/not-uploaded.txt`, name: "x" }],
    });
    assert.equal(missingFile.status, 422);
    assert.match(JSON.stringify(missingFile.body), /invalid_file/);
    const badShop = await sendTo(users.m1.token, deal.deal_id, "kitchen");
    assert.equal(badShop.status, 422);
    assert.match(JSON.stringify(badShop.body), /invalid_shop/);
    const other = await orderDeal("other deal");
    const path = `${other.deal_id}/${RUN}-foreign.txt`;
    await upload(users.m1.token, path);
    const foreign = await handoff(users.m1.token, deal, {
      p_files: [{ path, name: "x" }],
    });
    assert.equal(foreign.status, 422);
    assert.match(JSON.stringify(foreign.body), /invalid_file/);
    assert.equal(await getOrder(deal.deal_id), undefined);
  });

  it("needs the order stage on, and a colleague may send too", async () => {
    const created = await rpc(users.m1.token, "create_manual_deal", {
      p_name: "unsigned",
      p_new_contact: { first_name: "U" },
    });
    const early = await handoff(users.m1.token, created.body);
    assert.equal(early.status, 422);
    assert.match(JSON.stringify(early.body), /order_stage_required/);

    const deal = await orderDeal("owner rules");
    const colleague = await handoff(users.m2.token, deal);
    assert.equal(colleague.status, 200, JSON.stringify(colleague.body));
    assert.ok(await getOrder(deal.deal_id));
    for (const key of ["shop", "boss", "nobody"]) {
      const denied = await handoff(users[key].token, deal, {
        p_reorder: true,
      });
      assert.equal(denied.status, 403, key);
    }
  });

  it("is possible from the order stage on, whatever the design stage", async () => {
    const deal = await orderDeal("from design");
    const moved = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: deal.deal_id,
      p_expected_version: deal.version,
      p_to_stage: "design-ready",
    });
    const res = await handoff(users.m1.token, deal);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await getDeal(deal.deal_id)).stage, "design-ready");
    assert.equal(moved.status, 200);
  });

  it("asks nothing about the payment when a part is sent, and keeps the reminder in the hands of the manager", async () => {
    const deal = await orderDeal("payment task");
    const free = await handoff(users.m1.token, deal, {
      p_payment_due_at: null,
    });
    assert.equal(free.status, 200, JSON.stringify(free.body));
    const tasks = async () =>
      (
        await rest(
          SECRET,
          "GET",
          `/rest/v1/tasks?deal_id=eq.${deal.deal_id}&type=eq.payment&done_date=is.null`,
        )
      ).body;
    assert.deepEqual(
      await tasks(),
      [],
      "no task unless the manager asks for it",
    );

    const due = inDays(2);
    const set = await rpc(users.m1.token, "set_payment_reminder", {
      p_deal_id: deal.deal_id,
      p_due_at: due,
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.equal((await tasks()).length, 1);
    assert.equal(new Date((await tasks())[0].due_date).toISOString(), due);

    // a repeat moves the date of the same task
    const later = inDays(5);
    await rpc(users.m1.token, "set_payment_reminder", {
      p_deal_id: deal.deal_id,
      p_due_at: later,
    });
    const open = await tasks();
    assert.equal(open.length, 1);
    assert.equal(new Date(open[0].due_date).toISOString(), later);

    // a moment given with the sending does the same
    const third = await sendTo(users.m1.token, deal.deal_id, "signs", {
      p_payment_due_at: inDays(7),
    });
    assert.equal(third.status, 200, JSON.stringify(third.body));
    assert.equal((await tasks()).length, 1);

    const noDate = await rpc(users.m1.token, "set_payment_reminder", {
      p_deal_id: deal.deal_id,
      p_due_at: null,
    });
    assert.equal(noDate.status, 422);
    for (const key of ["shop", "nobody"]) {
      const denied = await rpc(users[key].token, "set_payment_reminder", {
        p_deal_id: deal.deal_id,
        p_due_at: due,
      });
      assert.equal(denied.status, 403, key);
    }
  });

  it("closes the reminder when the deal is paid in full, with a record in the history", async () => {
    const deal = await orderDeal("paid in full");
    await handoff(users.m1.token, deal);
    await rpc(users.m1.token, "set_payment_reminder", {
      p_deal_id: deal.deal_id,
      p_due_at: inDays(2),
    });
    const open = await rest(
      SECRET,
      "GET",
      `/rest/v1/tasks?deal_id=eq.${deal.deal_id}&type=eq.payment&done_date=is.null`,
    );
    assert.equal(open.body.length, 1);

    const partly = await rpc(users.m1.token, "register_payment", {
      p_deal_id: deal.deal_id,
      p_kind: "payment",
      p_amount: 40000,
    });
    assert.equal(partly.status, 200);
    assert.equal(
      (
        await rest(
          SECRET,
          "GET",
          `/rest/v1/tasks?deal_id=eq.${deal.deal_id}&type=eq.payment&done_date=is.null`,
        )
      ).body.length,
      1,
    );
    const rest60 = await rpc(users.m1.token, "register_payment", {
      p_deal_id: deal.deal_id,
      p_kind: "payment",
      p_amount: 60000,
    });
    assert.equal(rest60.status, 200);
    const left = await rest(
      SECRET,
      "GET",
      `/rest/v1/tasks?deal_id=eq.${deal.deal_id}&type=eq.payment&done_date=is.null`,
    );
    assert.deepEqual(left.body, []);
    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${deal.deal_id}&event=eq.payment_due&order=id`,
    );
    // the task was put with the sending, its date was moved, the full payment closed it
    assert.equal(history.body.length, 3);
    assert.match(history.body[2].reason, /Полная оплата/);
  });

  it("keeps the deal on the board after the sending, finished only when every task is ready", async () => {
    const { dealId, orderId } = await orderInWorkshop("on the board");
    const row = await getDeal(dealId);
    const won = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: dealId,
      p_expected_version: row.version,
      p_to_stage: "won",
    });
    assert.equal(won.status, 422);
    assert.match(JSON.stringify(won.body), /won_requires_ready_order/);

    // a second task that is not ready keeps the deal open
    const path = `${dealId}/${RUN}-second.txt`;
    await upload(users.m1.token, path);
    const second = await sendTo(users.m1.token, dealId, "signs", {
      p_files: [{ path, name: "x" }],
    });
    await moveOrder(users.shop.token, orderId, "ready", 1);
    const still = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: dealId,
      p_expected_version: (await getDeal(dealId)).version,
      p_to_stage: "won",
    });
    assert.equal(still.status, 422, "the signs task is not ready");
    await moveOrder(users.boss.token, second.body.order_id, "ready", 1);
    await settleDeal(dealId);
    const done = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: dealId,
      p_expected_version: (await getDeal(dealId)).version,
      p_to_stage: "won",
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
  });

  it("cannot be bypassed through the Data API", async () => {
    const deal = await orderDeal("bypass");
    const insert = await rest(
      users.m1.token,
      "POST",
      "/rest/v1/production_orders",
      {
        deal_id: deal.deal_id,
        shop: "typography",
        product_name: "x",
      },
    );
    assert.ok([401, 403].includes(insert.status), JSON.stringify(insert.body));
    const patch = await rest(
      users.m1.token,
      "PATCH",
      `/rest/v1/deals?id=eq.${deal.deal_id}`,
      { sent_to_production_at: new Date().toISOString() },
    );
    assert.equal(patch.status, 403);
  });
});

describe("the workshop", () => {
  it("sees the tasks of its own workshop and nothing of sales", async () => {
    const { dealId, orderId } = await orderInWorkshop("workshop view");
    // the signs workshop does not see the task of the typography
    const foreign = await rest(
      users.boss.token,
      "GET",
      `/rest/v1/production_orders?id=eq.${orderId}`,
    );
    assert.deepEqual(foreign.body, []);
    for (const key of ["shop", "boss"]) {
      const orders = await rest(
        users[key].token,
        "GET",
        `/rest/v1/production_orders?deal_id=eq.${dealId}`,
      );
      assert.equal(orders.body.length, key === "shop" ? 1 : 0, key);
      if (key === "shop") {
        assert.equal(orders.body[0].customer_name, "workshop view Клиентов");
        // nothing about money in the answer
        assert.ok(!("amount" in orders.body[0]));
      }
      for (const table of [
        "deals",
        "contacts",
        "companies",
        "tasks",
        "deal_notes",
        "deal_stage_history",
        "contacts_summary",
        "activity_log",
      ]) {
        const res = await rest(users[key].token, "GET", `/rest/v1/${table}`);
        assert.deepEqual(res.body, [], `${key} must not read ${table}`);
      }
      const byId = await rest(
        users[key].token,
        "GET",
        `/rest/v1/deals?id=eq.${dealId}`,
      );
      assert.deepEqual(byId.body, []);
      const search = await rpc(users[key].token, "global_search", {
        query: "workshop",
      });
      assert.deepEqual(search.body, []);
    }
  });

  it("reads the files of the task of its own workshop, and of no other", async () => {
    const deal = await orderDeal("files access");
    const path = `${deal.deal_id}/${RUN}-print.txt`;
    await upload(users.m1.token, path, "secret layout");
    // before the handoff the workshop has no right to the file
    assert.notEqual((await download(users.shop.token, path)).status, 200);
    const res = await handoff(users.m1.token, deal, {
      p_files: [{ path, name: "print.txt" }],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const shop = await download(users.shop.token, path);
    assert.equal(shop.status, 200);
    assert.equal(await shop.text(), "secret layout");
    // the signs workshop has no task with this file
    assert.notEqual((await download(users.boss.token, path)).status, 200);
    assert.equal((await download(users.m1.token, path)).status, 200);
    // a colleague works with the deal, so with its files too
    assert.equal((await download(users.m2.token, path)).status, 200);
    assert.notEqual((await download(users.nobody.token, path)).status, 200);
    // the bucket is private: there is no public address
    const anon = await fetch(
      `${API}/storage/v1/object/public/order-files/${path}`,
    );
    assert.notEqual(anon.status, 200);
  });

  it("is visible to every manager and hidden from people without a role", async () => {
    const { orderId } = await orderInWorkshop("visibility");
    const own = await rest(
      users.m1.token,
      "GET",
      `/rest/v1/production_orders?id=eq.${orderId}`,
    );
    assert.equal(own.body.length, 1);
    const colleague = await rest(
      users.m2.token,
      "GET",
      `/rest/v1/production_orders?id=eq.${orderId}`,
    );
    assert.equal(colleague.body.length, 1);
    const outsider = await rest(
      users.nobody.token,
      "GET",
      `/rest/v1/production_orders?id=eq.${orderId}`,
    );
    assert.deepEqual(outsider.body, []);
    const head = await rest(
      users.admin.token,
      "GET",
      `/rest/v1/production_orders?id=eq.${orderId}`,
    );
    assert.equal(head.body.length, 1);
  });

  it("is moved by the people of its workshop and by the sales people, not by the other workshops", async () => {
    const { orderId } = await orderInWorkshop("who moves");
    for (const key of ["nobody", "boss"]) {
      const res = await moveOrder(users[key].token, orderId, "ready", 1);
      assert.equal(res.status, 403, key);
    }
    const ok = await moveOrder(users.shop.token, orderId, "ready", 1);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const direct = await rest(
      users.shop.token,
      "PATCH",
      `/rest/v1/production_orders?id=eq.${orderId}`,
      { stage: "in-progress" },
    );
    assert.ok([401, 403].includes(direct.status));
  });
});

describe("ready order and the pinned notification", () => {
  it("creates one notification for the responsible manager in the same transition", async () => {
    const { dealId, orderId } = await orderInWorkshop("notify me");
    assert.deepEqual(await notificationsOf(orderId), []);

    const ready = await moveOrder(users.shop.token, orderId, "ready", 1);
    assert.equal(ready.status, 200, JSON.stringify(ready.body));
    assert.equal(ready.body.notified, true);

    const list = await notificationsOf(orderId);
    assert.equal(list.length, 1);
    assert.equal(list[0].recipient_sales_id, users.m1.salesId);
    assert.equal(list[0].kind, "order_ready");
    assert.equal(list[0].deal_id, dealId);
    assert.equal(list[0].payload.order_number, dealId);
    assert.equal(list[0].payload.shop, "typography");
    assert.equal(list[0].payload.customer_name, "notify me Клиентов");
    assert.equal(list[0].acknowledged_at, null);

    const order = await getOrder(dealId);
    assert.equal(order.stage, "ready");
    assert.ok(order.ready_at);
    assert.equal(order.ready_by, users.shop.salesId);
    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/order_stage_history?order_id=eq.${orderId}&order=id`,
    );
    assert.deepEqual(
      history.body.map((h) => `${h.from_stage ?? "-"}>${h.to_stage}`),
      ["->in-progress", "in-progress>ready"],
    );
  });

  it("does not duplicate the notification for a repeated or concurrent transition", async () => {
    const { orderId } = await orderInWorkshop("no duplicates");
    const key = `ready-${RUN}`;
    const results = await Promise.all([
      moveOrder(users.shop.token, orderId, "ready", 1, key),
      moveOrder(users.shop.token, orderId, "ready", 1, key),
      moveOrder(users.admin.token, orderId, "ready", 1, `${key}-owner`),
    ]);
    for (const res of results) {
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
    assert.equal(
      results.filter((r) => r.body.notified && !r.body.replayed).length,
      1,
    );
    assert.equal((await notificationsOf(orderId)).length, 1);
    // a later repeat after the commit changes nothing either
    const again = await moveOrder(users.shop.token, orderId, "ready", 2);
    assert.equal(again.status, 200);
    assert.equal((await notificationsOf(orderId)).length, 1);
  });

  it("creates a new notification when a returned order becomes ready again", async () => {
    const { orderId } = await orderInWorkshop("ready twice");
    await moveOrder(users.shop.token, orderId, "ready", 1);
    const back = await moveOrder(users.shop.token, orderId, "in-progress", 2);
    assert.equal(back.status, 200);
    assert.equal((await notificationsOf(orderId)).length, 1);
    const again = await moveOrder(users.shop.token, orderId, "ready", 3);
    assert.equal(again.status, 200);
    const list = await notificationsOf(orderId);
    assert.equal(list.length, 2);
    assert.deepEqual(
      list.map((n) => n.ready_cycle),
      [1, 2],
    );
  });

  it("rejects a stale version of the order", async () => {
    const { orderId } = await orderInWorkshop("stale order");
    await moveOrder(users.shop.token, orderId, "ready", 1);
    await moveOrder(users.shop.token, orderId, "in-progress", 2);
    const stale = await moveOrder(users.admin.token, orderId, "ready", 2);
    assert.equal(stale.status, 409);
    assert.match(JSON.stringify(stale.body), /order_version_conflict/);
    assert.equal((await notificationsOf(orderId)).length, 1);
  });

  it("shows the ready order to the manager, who can then close the deal as won", async () => {
    const { dealId, orderId } = await orderInWorkshop("won after ready");
    const before = await getDeal(dealId);
    const early = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: dealId,
      p_expected_version: before.version,
      p_to_stage: "won",
    });
    assert.equal(early.status, 422);
    assert.match(JSON.stringify(early.body), /won_requires_ready_order/);

    await moveOrder(users.shop.token, orderId, "ready", 1);
    const seen = await rest(
      users.m1.token,
      "GET",
      `/rest/v1/production_orders?id=eq.${orderId}`,
    );
    assert.equal(seen.body[0].stage, "ready");
    await settleDeal(dealId);
    const won = await rpc(users.m1.token, "transition_deal", {
      p_deal_id: dealId,
      p_expected_version: (await getDeal(dealId)).version,
      p_to_stage: "won",
    });
    assert.equal(won.status, 200, JSON.stringify(won.body));
    assert.equal((await getDeal(dealId)).stage, "won");
  });
});

describe("a manager who moves the task of a workshop", () => {
  it("marks it ready without a notification to himself, and the other managers are told", async () => {
    const { orderId } = await orderInWorkshop("manager moves");
    const res = await moveOrder(users.m1.token, orderId, "ready", 1);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.stage, "ready");
    assert.equal(res.body.notified, false);
    assert.deepEqual(await notificationsOf(orderId), []);

    // a colleague who is not the responsible manager moves it: the responsible one is told
    const other = await orderInWorkshop("colleague moves");
    const byColleague = await moveOrder(
      users.m2.token,
      other.orderId,
      "ready",
      1,
    );
    assert.equal(byColleague.status, 200, JSON.stringify(byColleague.body));
    assert.equal(byColleague.body.notified, true);
    assert.equal((await notificationsOf(other.orderId)).length, 1);
  });
});

describe("confirmation of a notification", () => {
  const readyOrder = async (name) => {
    const { orderId } = await orderInWorkshop(name);
    await moveOrder(users.shop.token, orderId, "ready", 1);
    const [notification] = await notificationsOf(orderId);
    return notification;
  };
  const pending = async (key) =>
    (
      await rest(
        users[key].token,
        "GET",
        "/rest/v1/notification_events?acknowledged_at=is.null&order=id",
      )
    ).body;

  it("lets only the recipient see, open and confirm it", async () => {
    const note = await readyOrder("only recipient");
    assert.ok((await pending("m1")).some((n) => n.id === note.id));
    for (const key of ["m2", "admin", "shop"]) {
      assert.ok(!(await pending(key)).some((n) => n.id === note.id), key);
    }
    const open = await rpc(users.m2.token, "open_notification", {
      p_id: note.id,
    });
    assert.equal(open.status, 404);
    const ack = await rpc(users.m2.token, "acknowledge_notification", {
      p_id: note.id,
    });
    assert.equal(ack.status, 403);
    assert.equal(
      (await pending("m1")).some((n) => n.id === note.id),
      true,
    );
  });

  it("needs the card to be opened before the confirmation", async () => {
    const note = await readyOrder("open first");
    const early = await rpc(users.m1.token, "acknowledge_notification", {
      p_id: note.id,
    });
    assert.equal(early.status, 422);
    assert.match(JSON.stringify(early.body), /open_first/);
    assert.ok((await pending("m1")).some((n) => n.id === note.id));

    const open = await rpc(users.m1.token, "open_notification", {
      p_id: note.id,
    });
    assert.equal(open.status, 200);
    // opening alone does not remove the notification
    assert.ok((await pending("m1")).some((n) => n.id === note.id));

    const ack = await rpc(users.m1.token, "acknowledge_notification", {
      p_id: note.id,
    });
    assert.equal(ack.status, 200, JSON.stringify(ack.body));
    assert.ok(ack.body.acknowledged_at);
    assert.ok(!(await pending("m1")).some((n) => n.id === note.id));

    const stored = (
      await rest(SECRET, "GET", `/rest/v1/notification_events?id=eq.${note.id}`)
    ).body[0];
    assert.equal(stored.acknowledged_by, users.m1.salesId);
  });

  it("keeps the first confirmation when it is repeated", async () => {
    const note = await readyOrder("repeat ack");
    await rpc(users.m1.token, "open_notification", { p_id: note.id });
    const [a, b] = await Promise.all([
      rpc(users.m1.token, "acknowledge_notification", { p_id: note.id }),
      rpc(users.m1.token, "acknowledge_notification", { p_id: note.id }),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(a.body.acknowledged_at, b.body.acknowledged_at);
  });

  it("cannot be created or changed through the Data API", async () => {
    const note = await readyOrder("direct writes");
    const patch = await rest(
      users.m1.token,
      "PATCH",
      `/rest/v1/notification_events?id=eq.${note.id}`,
      { acknowledged_at: new Date().toISOString() },
    );
    assert.ok([401, 403].includes(patch.status), JSON.stringify(patch.body));
    const insert = await rest(
      users.m1.token,
      "POST",
      "/rest/v1/notification_events",
      {
        recipient_sales_id: users.m1.salesId,
        kind: "order_ready",
        order_id: note.order_id,
        deal_id: note.deal_id,
        ready_cycle: 99,
      },
    );
    assert.ok([401, 403].includes(insert.status));
  });
});
