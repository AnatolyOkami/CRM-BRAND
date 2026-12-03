// Integration tests of the design stages, the approval by parts and the data of the installation
// against a real local Supabase.
//
//   npx supabase db reset --local && node --test supabase/tests/design-api.test.mjs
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

before(async () => {
  await setupUsers();
  await setRoles("nobody", ["designer"]);
});
// the account "nobody" is the designer here: leave it as it was
after(() => setRoles("nobody", []));

const move = (token, deal, to, extra = {}) =>
  rpc(token, "transition_deal", {
    p_deal_id: deal.deal_id,
    p_expected_version: deal.version,
    p_to_stage: to,
    ...extra,
  });

// A deal of the manager m1 that stands in the given stage
const dealAt = async (name, stage) => {
  const created = await rpc(users.m1.token, "create_manual_deal", {
    p_name: `${name} ${RUN}`,
    p_new_contact: { first_name: name },
    p_amount: 100000,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  let current = created.body;
  const path = ["order"];
  if (stage !== "order") path.push(stage);
  for (const to of path) {
    const res = await move(users.m1.token, current, to);
    assert.equal(res.status, 200, `${to}: ${JSON.stringify(res.body)}`);
    current = res.body;
  }
  return current;
};

const notificationsOf = async (dealId) =>
  (
    await rest(
      SECRET,
      "GET",
      `/rest/v1/notification_events?deal_id=eq.${dealId}&kind=eq.design_ready&order=id`,
    )
  ).body;

describe("the design stages", () => {
  it("lets the designer take the task, finish the layout and approve, inside the design stages", async () => {
    const deal = await dealAt("walk", "design-task");
    const queue = await rest(
      users.nobody.token,
      "GET",
      `/rest/v1/deals?id=eq.${deal.deal_id}`,
    );
    assert.equal(queue.body.length, 1, "the designer sees the queue");

    let current = deal;
    for (const to of [
      "design-in-progress",
      "design-ready",
      "approval",
      "approved",
    ]) {
      const res = await move(users.nobody.token, current, to);
      assert.equal(res.status, 200, `${to}: ${JSON.stringify(res.body)}`);
      current = res.body;
    }
    const row = await getDeal(deal.deal_id);
    assert.equal(row.stage, "approved");
    assert.equal(
      row.designer_id,
      users.nobody.salesId,
      "the designer stays on the card",
    );
    assert.equal(row.sales_id, users.m1.salesId, "the owner does not change");

    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${deal.deal_id}&event=eq.stage&changed_by=eq.${users.nobody.salesId}&order=id`,
    );
    assert.deepEqual(
      history.body.map((h) => h.to_stage),
      ["design-in-progress", "design-ready", "approval", "approved"],
      "the author and the date are in the history",
    );
  });

  it("keeps the designer out of every other stage and out of the deals of other stages", async () => {
    const deal = await dealAt("limits", "design-task");
    for (const to of ["order", "processing", "lost", "won", "opportunity"]) {
      const res = await move(users.nobody.token, deal, to, { p_reason: "x" });
      assert.equal(res.status, 403, to);
    }
    const sales = await dealAt("in sales", "order");
    const tooFar = await move(users.nobody.token, sales, "design-task");
    assert.ok([403, 404].includes(tooFar.status), `${tooFar.status}`);
    assert.equal((await getDeal(sales.deal_id)).stage, "order");
    for (const command of [
      "claim_deal",
      "assign_deal",
      "set_deal_source",
      "log_call_result",
    ]) {
      const res = await rpc(users.nobody.token, command, {
        p_deal_id: deal.deal_id,
      });
      assert.ok(
        [403, 404, 422].includes(res.status),
        `${command}: ${res.status}`,
      );
    }
  });

  it("tells the manager that the layout is ready, once", async () => {
    const deal = await dealAt("notify", "design-in-progress");
    const key = `ready-${RUN}`;
    const [a, b] = await Promise.all([
      move(users.nobody.token, deal, "design-ready", { p_request_key: key }),
      move(users.nobody.token, deal, "design-ready", { p_request_key: key }),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    const list = await notificationsOf(deal.deal_id);
    assert.equal(list.length, 1);
    assert.equal(list[0].recipient_sales_id, users.m1.salesId);
    assert.equal(list[0].order_id, null);
    assert.equal(list[0].payload.deal_name, `notify ${RUN}`);
    // the manager sees and confirms it
    const seen = await rest(
      users.m1.token,
      "GET",
      `/rest/v1/notification_events?id=eq.${list[0].id}`,
    );
    assert.equal(seen.body.length, 1);
    const opened = await rpc(users.m1.token, "open_notification", {
      p_id: list[0].id,
    });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    const acked = await rpc(users.m1.token, "acknowledge_notification", {
      p_id: list[0].id,
    });
    assert.equal(acked.status, 200, JSON.stringify(acked.body));
    // the manager moving the deal alone tells nobody
    const own = await dealAt("own move", "design-in-progress");
    await move(users.m1.token, own, "design-ready");
    assert.deepEqual(await notificationsOf(own.deal_id), []);
  });
});

describe("approval by parts", () => {
  it("keeps the marks of the parts, who approved and when, and the history", async () => {
    const deal = await dealAt("parts", "approval");
    const cards = await rpc(users.m1.token, "save_deal_part", {
      p_deal_id: deal.deal_id,
      p_name: "Визитки",
      p_client_layout: true,
      p_approved: true,
    });
    assert.equal(cards.status, 200, JSON.stringify(cards.body));
    const sign = await rpc(users.nobody.token, "save_deal_part", {
      p_deal_id: deal.deal_id,
      p_name: "Вывеска",
    });
    assert.equal(
      sign.status,
      200,
      "the designer works with the parts of a design deal",
    );

    const parts = async () =>
      (
        await rest(
          users.m1.token,
          "GET",
          `/rest/v1/deal_parts?deal_id=eq.${deal.deal_id}&order=id`,
        )
      ).body;
    let list = await parts();
    assert.deepEqual(
      list.map((p) => [p.name, p.approved, p.client_layout]),
      [
        ["Визитки", true, true],
        ["Вывеска", false, false],
      ],
    );
    assert.equal(list[0].approved_by, users.m1.salesId);
    assert.ok(list[0].approved_at);
    assert.equal(list[1].approved_at, null);

    const approve = await rpc(users.nobody.token, "save_deal_part", {
      p_deal_id: deal.deal_id,
      p_id: sign.body.id,
      p_approved: true,
    });
    assert.equal(approve.status, 200);
    list = await parts();
    assert.equal(list[1].approved, true);
    assert.equal(list[1].approved_by, users.nobody.salesId);
    // taking the approval back clears who and when
    await rpc(users.m1.token, "save_deal_part", {
      p_deal_id: deal.deal_id,
      p_id: sign.body.id,
      p_approved: false,
    });
    list = await parts();
    assert.equal(list[1].approved, false);
    assert.equal(list[1].approved_at, null);
    assert.equal(list[1].approved_by, null);

    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${deal.deal_id}&event=eq.part&order=id`,
    );
    assert.equal(history.body.length, 4);
    assert.match(history.body[0].reason, /Визитки.*согласована.*макет клиента/);

    const removed = await rpc(users.m1.token, "delete_deal_part", {
      p_id: cards.body.id,
    });
    assert.equal(removed.status, 200);
    assert.equal((await parts()).length, 1);
  });

  it("is closed to everybody who does not work with the deal, and validates the name", async () => {
    const design = await dealAt("closed", "design-task");
    const sales = await dealAt("sales part", "order");
    const empty = await rpc(users.m1.token, "save_deal_part", {
      p_deal_id: design.deal_id,
      p_name: "  ",
    });
    assert.equal(empty.status, 422);
    const tooFar = await rpc(users.nobody.token, "save_deal_part", {
      p_deal_id: sales.deal_id,
      p_name: "x",
    });
    assert.equal(
      tooFar.status,
      403,
      "a designer has no part of a deal that is not in design",
    );
    for (const key of ["shop"]) {
      const res = await rpc(users[key].token, "save_deal_part", {
        p_deal_id: design.deal_id,
        p_name: "x",
      });
      assert.equal(res.status, 403, key);
    }
    const direct = await rest(users.m1.token, "POST", "/rest/v1/deal_parts", {
      deal_id: design.deal_id,
      name: "direct",
    });
    assert.ok([401, 403].includes(direct.status));
  });
});

describe("the data of the installation", () => {
  it("may be filled in part or left empty, and the history keeps the change", async () => {
    const deal = await dealAt("install", "approval");
    const partly = await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_address: "ул. Ленина, 5",
      p_contact_phone: "+7 900 111-22-33",
    });
    assert.equal(partly.status, 200, JSON.stringify(partly.body));
    let row = await getDeal(deal.deal_id);
    assert.equal(row.install_address, "ул. Ленина, 5");
    assert.equal(row.install_contact_phone, "+7 900 111-22-33");
    assert.equal(row.install_when, null);
    assert.equal(row.install_contact_name, null);

    const empty = await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
    });
    assert.equal(empty.status, 200);
    row = await getDeal(deal.deal_id);
    assert.equal(row.install_address, null);

    const byDesigner = await rpc(users.nobody.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_when: "после 15:00, будни",
      p_contact_name: "Пётр",
    });
    assert.equal(byDesigner.status, 200);
    assert.equal((await getDeal(deal.deal_id)).install_contact_name, "Пётр");
    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${deal.deal_id}&event=eq.install_info`,
    );
    assert.equal(history.body.length, 3);
  });

  it("is protected: no direct update, no foreign role, no huge text", async () => {
    const deal = await dealAt("install guard", "approval");
    const direct = await rest(
      users.m1.token,
      "PATCH",
      `/rest/v1/deals?id=eq.${deal.deal_id}`,
      { install_address: "hacked" },
    );
    assert.equal(direct.status, 403);
    const foreign = await rpc(users.shop.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_address: "x",
    });
    assert.equal(foreign.status, 403);
    const long = await rpc(users.m1.token, "set_install_info", {
      p_deal_id: deal.deal_id,
      p_address: "x".repeat(301),
    });
    assert.equal(long.status, 422);
    const sales = await dealAt("sales install", "order");
    const designer = await rpc(users.nobody.token, "set_install_info", {
      p_deal_id: sales.deal_id,
      p_address: "x",
    });
    assert.equal(designer.status, 403);
  });
});

describe("the sending to a workshop by a designer", () => {
  const send = (token, dealId) =>
    rpc(token, "send_to_workshop", {
      p_deal_id: dealId,
      p_shop: "typography",
      p_product_name: "Визитки",
      p_payment_due_at: new Date(Date.now() + 86400_000).toISOString(),
    });

  it("is refused to a designer without the permission, by the server too", async () => {
    const deal = await dealAt("no permission", "approved");
    const res = await send(users.nobody.token, deal.deal_id);
    assert.equal(res.status, 403);
    const orders = await rest(
      SECRET,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${deal.deal_id}`,
    );
    assert.deepEqual(orders.body, []);
  });

  it("is allowed to a designer who was given the permission, for the deals of the design stages only", async () => {
    await setRoles("nobody", ["designer", "designer_sender"]);
    const design = await dealAt("permitted", "approved");
    const ok = await send(users.nobody.token, design.deal_id);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(
      await getDeal(design.deal_id).then((d) => d.sent_to_production_at),
    );
    const seen = await rest(
      users.nobody.token,
      "GET",
      `/rest/v1/production_orders?deal_id=eq.${design.deal_id}`,
    );
    assert.equal(seen.body.length, 1, "the designer who sent sees the task");

    const sales = await dealAt("permitted sales", "order");
    const tooFar = await send(users.nobody.token, sales.deal_id);
    assert.ok([403, 404].includes(tooFar.status), `${tooFar.status}`);
    // the permission without the role of the designer gives nothing
    await setRoles("nobody", ["designer_sender"]);
    const other = await dealAt("permission alone", "approved");
    const alone = await send(users.nobody.token, other.deal_id);
    assert.ok([403, 404].includes(alone.status), `${alone.status}`);
    await setRoles("nobody", ["designer"]);
  });
});
