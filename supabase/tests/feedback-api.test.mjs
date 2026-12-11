// Integration tests of the responsible of a deal, the assignee and the notes of a workshop task, the moves of
// the designer and the installation board, against a real local Supabase.
//
//   npx supabase db reset --local && node --test supabase/tests/feedback-api.test.mjs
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
  await setRoles("shop", ["shop_typography"]);
  await setRoles("boss", ["shop_signs"]);
});

const move = (token, deal, to) =>
  rpc(token, "transition_deal", {
    p_deal_id: deal.deal_id,
    p_expected_version: deal.version,
    p_to_stage: to,
  });

const dealAt = async (name, stage) => {
  const created = await rpc(users.m1.token, "create_manual_deal", {
    p_name: `${name} ${RUN}`,
    p_new_contact: { first_name: name },
    p_amount: 100000,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  let current = created.body;
  const path = stage === "order" ? ["order"] : ["order", stage];
  for (const to of path) {
    const res = await move(users.m1.token, current, to);
    assert.equal(res.status, 200, `${to}: ${JSON.stringify(res.body)}`);
    current = res.body;
  }
  return current;
};

const send = (token, dealId, shop = "typography") =>
  rpc(token, "send_to_workshop", {
    p_deal_id: dealId,
    p_shop: shop,
    p_product_name: "Баннер",
    p_install_date: shop === "typography" ? null : "2026-12-20",
  });

describe("the moves of a designer", () => {
  it("moves a deal between the order and the design stages, not into the sales work", async () => {
    const deal = await dealAt("designer moves", "order");
    const toDesign = await move(users.nobody.token, deal, "design-task");
    assert.equal(toDesign.status, 200, JSON.stringify(toDesign.body));
    const back = await move(users.nobody.token, toDesign.body, "order");
    assert.equal(back.status, 200, JSON.stringify(back.body));
    const tooFar = await move(users.nobody.token, back.body, "won");
    assert.equal(tooFar.status, 403);
  });

  it("sends a deal of a design stage to a workshop, whatever the extra roles", async () => {
    const deal = await dealAt("designer sends", "approved");
    const res = await send(users.nobody.token, deal.deal_id, "wide-format");
    assert.equal(res.status, 200, JSON.stringify(res.body));
  });
});

describe("the responsible of a deal", () => {
  it("lists the people with their roles for the dropdown", async () => {
    // somebody who works for every office reads the whole directory
    const res = await rpc(users.admin.token, "list_staff_directory", {});
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const designer = res.body.find((p) => p.id === users.nobody.salesId);
    assert.deepEqual(designer.roles, ["designer"]);
    // a person of an office reads only the colleagues of the own office
    const own = await rpc(users.m1.token, "list_staff_directory", {});
    assert.equal(own.status, 200, JSON.stringify(own.body));
    const ids = own.body.map((p) => p.id);
    assert.ok(ids.includes(users.m2.salesId));
    assert.ok(!ids.includes(users.mixm.salesId));
    assert.ok(!ids.includes(users.mixhead.salesId));
    // a person without any working role reads nothing
    await setRoles("nobody", []);
    const refused = await rpc(users.nobody.token, "list_staff_directory", {});
    assert.equal(refused.status, 403);
    await setRoles("nobody", ["designer"]);
  });

  it("puts a designer or a colleague on the deal and writes it into the history", async () => {
    const deal = await dealAt("responsible", "design-task");
    const res = await rpc(users.m1.token, "set_deal_responsible", {
      p_deal_id: deal.deal_id,
      p_expected_version: deal.version,
      p_sales_id: users.nobody.salesId,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await getDeal(deal.deal_id)).sales_id, users.nobody.salesId);
    const history = await rest(
      SECRET,
      "GET",
      `/rest/v1/deal_stage_history?deal_id=eq.${deal.deal_id}&event=eq.assigned`,
    );
    assert.equal(history.body.at(-1).to_sales_id, users.nobody.salesId);
    // a workshop employee or an installer cannot be responsible for a deal
    const stale = await rpc(users.m1.token, "set_deal_responsible", {
      p_deal_id: deal.deal_id,
      p_expected_version: res.body.version,
      p_sales_id: users.shop.salesId,
    });
    assert.equal(stale.status, 422);
    // nor can they choose the responsible
    const refused = await rpc(users.shop.token, "set_deal_responsible", {
      p_deal_id: deal.deal_id,
      p_expected_version: res.body.version,
      p_sales_id: users.m1.salesId,
    });
    assert.equal(refused.status, 403);
  });
});

describe("the assignee and the notes of a workshop task", () => {
  it("puts the only employee of the workshop on the task, and the one who takes it when several work there", async () => {
    const deal = await dealAt("assignee", "approved");
    const sent = await send(users.m1.token, deal.deal_id);
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const order = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/production_orders?id=eq.${sent.body.order_id}`,
      )
    ).body[0];
    assert.equal(order.assignee_id, users.shop.salesId);

    // two people in the workshop: nobody is put on the task, the one who moves it takes it
    await setRoles("boss", ["shop_typography"]);
    const second = await dealAt("assignee two", "approved");
    const sentTwo = await send(users.m1.token, second.deal_id);
    const taskTwo = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/production_orders?id=eq.${sentTwo.body.order_id}`,
      )
    ).body[0];
    assert.equal(taskTwo.assignee_id, null);
    const done = await rpc(users.boss.token, "transition_production_order", {
      p_order_id: taskTwo.id,
      p_expected_version: taskTwo.version,
      p_to_stage: "ready",
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const after = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/production_orders?id=eq.${taskTwo.id}`,
      )
    ).body[0];
    assert.equal(after.assignee_id, users.boss.salesId);

    // the manager chooses another person of that workshop, not a stranger
    const set = await rpc(users.m1.token, "set_order_assignee", {
      p_order_id: taskTwo.id,
      p_sales_id: users.shop.salesId,
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    await setRoles("boss", ["shop_signs"]);
    const stranger = await rpc(users.m1.token, "set_order_assignee", {
      p_order_id: taskTwo.id,
      p_sales_id: users.boss.salesId,
    });
    assert.equal(stranger.status, 422);
  });

  it("keeps the notes for the workshop and the manager, and the message for the installer apart", async () => {
    const deal = await dealAt("notes", "approved");
    const sent = await send(users.m1.token, deal.deal_id);
    const orderId = sent.body.order_id;
    const note = await rpc(users.shop.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "Нужен лак",
    });
    assert.equal(note.status, 200, JSON.stringify(note.body));
    const forInstaller = await rpc(users.shop.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "Хрупкое, брать двумя руками",
      p_for_installer: true,
    });
    assert.equal(forInstaller.status, 200);
    const empty = await rpc(users.shop.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "  ",
    });
    assert.equal(empty.status, 422);
    const badFile = await rpc(users.shop.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "файл",
      p_files: [{ path: "999999/none.pdf", name: "none.pdf" }],
    });
    assert.equal(badFile.status, 422);

    const read = (token) =>
      rest(
        token,
        "GET",
        `/rest/v1/production_order_notes?order_id=eq.${orderId}&order=id`,
      );
    assert.equal((await read(users.shop.token)).body.length, 2);
    assert.equal((await read(users.m1.token)).body.length, 2);
    // another workshop reads nothing of it, the designer neither
    assert.deepEqual((await read(users.boss.token)).body, []);
    assert.deepEqual((await read(users.nobody.token)).body, []);
    // and cannot write a note on the task
    const foreign = await rpc(users.boss.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "чужой",
    });
    assert.equal(foreign.status, 403);
  });
});

describe("the installation board", () => {
  const jobOf = async (token, dealId) => {
    const res = await rpc(token, "list_installation_jobs", {});
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.find((job) => job.deal_id === dealId);
  };
  const status = (token, dealId, to) =>
    rpc(token, "set_install_status", { p_deal_id: dealId, p_status: to });

  it("shows the installer what is ready and lets them take the job and finish it", async () => {
    const deal = await dealAt("install", "approved");
    const sent = await send(users.m1.token, deal.deal_id, "signs");
    const orderId = sent.body.order_id;
    await rpc(users.boss.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "Для монтажника",
      p_for_installer: true,
    });
    await rpc(users.boss.token, "add_order_note", {
      p_order_id: orderId,
      p_body: "Только для цеха",
    });

    const job = await jobOf(users.m2.token, deal.deal_id);
    assert.equal(job.install_status, "to-plan");
    assert.equal(job.orders[0].stage, "in-progress");
    assert.deepEqual(
      job.notes.map((n) => n.body),
      ["Для монтажника"],
      "the installer reads only the message meant for them",
    );
    assert.equal("amount" in job, false, "no money for the installer");

    // nothing is ready yet
    const early = await status(users.m2.token, deal.deal_id, "planned");
    assert.equal(early.status, 422);
    const order = (
      await rest(SECRET, "GET", `/rest/v1/production_orders?id=eq.${orderId}`)
    ).body[0];
    await rpc(users.boss.token, "transition_production_order", {
      p_order_id: orderId,
      p_expected_version: order.version,
      p_to_stage: "ready",
    });

    const taken = await status(users.m2.token, deal.deal_id, "planned");
    assert.equal(taken.status, 200, JSON.stringify(taken.body));
    assert.equal((await getDeal(deal.deal_id)).installer_id, users.m2.salesId);
    // nobody else with the role may finish somebody's job; the designer sees no board
    assert.equal(
      (await rpc(users.nobody.token, "list_installation_jobs", {})).status,
      403,
    );
    const done = await status(users.m2.token, deal.deal_id, "done");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(
      (await jobOf(users.m1.token, deal.deal_id)).install_status,
      "done",
    );
    const again = await status(users.m2.token, deal.deal_id, "planned");
    assert.equal(again.status, 200, "back into work");
    const back = await status(users.m1.token, deal.deal_id, "to-plan");
    assert.equal(back.status, 200, "the manager gives it back to planning");
    assert.equal((await getDeal(deal.deal_id)).installer_id, null);
  });

  it("refuses the deals that are not in production and the people without the role", async () => {
    const deal = await dealAt("install none", "approved");
    const res = await status(users.m2.token, deal.deal_id, "planned");
    assert.equal(res.status, 422);
    const refused = await status(users.shop.token, deal.deal_id, "planned");
    assert.equal(refused.status, 403);
  });
});
