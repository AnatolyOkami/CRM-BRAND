// Integration tests of the offices: every office sees its own deals, customers and partners, the workshops and
// the installers see every office. See sales-api.test.mjs for how to start the local Supabase.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import {
  RUN,
  SECRET,
  offices,
  rest,
  rpc,
  setupUsers,
  users,
} from "./helpers.mjs";

before(setupUsers);

const ids = (res) => res.body.map((row) => row.id).sort();

// A deal of the given person that has reached the stage "order"
const orderDeal = async (key, name) => {
  const created = await rpc(users[key].token, "create_manual_deal", {
    p_name: `${name} ${RUN}`,
    p_new_contact: { first_name: name },
    p_amount: 50000,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const moved = await rpc(users[key].token, "transition_deal", {
    p_deal_id: created.body.deal_id,
    p_expected_version: created.body.version,
    p_to_stage: "order",
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  return moved.body;
};

const send = (key, dealId, shop) =>
  rpc(users[key].token, "send_to_workshop", {
    p_deal_id: dealId,
    p_shop: shop,
    p_product_name: "Баннер 3×6",
    p_install_date: shop === "typography" ? null : "2026-12-20",
  });

describe("offices", () => {
  let a;
  let b;
  let contactA;
  let orderA;
  let orderB;

  before(async () => {
    a = await orderDeal("m1", "deal of the first office");
    b = await orderDeal("mixm", "deal of the second office");
    contactA =
      a.contact_id ??
      (await rest(SECRET, "GET", `/rest/v1/deals?id=eq.${a.deal_id}`)).body[0]
        .contact_ids[0];
    const sentA = await send("m1", a.deal_id, "typography");
    assert.equal(sentA.status, 200, JSON.stringify(sentA.body));
    orderA = sentA.body.order_id;
    const sentB = await send("mixm", b.deal_id, "typography");
    assert.equal(sentB.status, 200, JSON.stringify(sentB.body));
    orderB = sentB.body.order_id;
  });

  it("puts a new deal into the office of the person who creates it", async () => {
    const rows = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/deals?id=in.(${a.deal_id},${b.deal_id})&select=id,office_id`,
      )
    ).body;
    assert.equal(rows.find((r) => r.id === a.deal_id).office_id, offices.brend);
    assert.equal(rows.find((r) => r.id === b.deal_id).office_id, offices.mix);
  });

  it("does not let a person of one office name another office", async () => {
    const res = await rpc(users.mixm.token, "create_manual_deal", {
      p_name: `named office ${RUN}`,
      p_office_id: offices.brend,
      p_new_contact: { first_name: "Named" },
    });
    assert.equal(res.status, 200);
    const row = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/deals?id=eq.${res.body.deal_id}&select=office_id`,
      )
    ).body[0];
    assert.equal(row.office_id, offices.mix);
  });

  it("asks the administrator to name the office", async () => {
    const res = await rpc(users.admin.token, "create_manual_deal", {
      p_name: `no office ${RUN}`,
      p_new_contact: { first_name: "No" },
    });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body), /office_required/);
  });

  it("shows a manager only the deals and customers of the own office", async () => {
    const path = `/rest/v1/deals?id=in.(${a.deal_id},${b.deal_id})&select=id`;
    assert.deepEqual(ids(await rest(users.m1.token, "GET", path)), [a.deal_id]);
    assert.deepEqual(ids(await rest(users.mixm.token, "GET", path)), [
      b.deal_id,
    ]);
    assert.deepEqual(
      ids(await rest(users.admin.token, "GET", path)),
      [a.deal_id, b.deal_id].sort(),
    );
    const customer = await rest(
      users.mixm.token,
      "GET",
      `/rest/v1/contacts?id=eq.${contactA}&select=id`,
    );
    assert.deepEqual(customer.body, []);
  });

  it("answers not found to a command on a deal of another office", async () => {
    const claim = await rpc(users.mixm.token, "claim_deal", {
      p_deal_id: a.deal_id,
    });
    assert.equal(claim.status, 404);
    const move = await rpc(users.mixm.token, "transition_deal", {
      p_deal_id: a.deal_id,
      p_expected_version: a.version,
      p_to_stage: "approved",
    });
    assert.equal(move.status, 404);
    const source = await rpc(users.mixm.token, "set_deal_source", {
      p_deal_id: a.deal_id,
      p_expected_version: a.version,
      p_source: "other",
    });
    assert.equal(source.status, 404);
    const send_ = await send("mixm", a.deal_id, "typography");
    assert.equal(send_.status, 404);
  });

  it("does not let a person move a deal to another office", async () => {
    const res = await rest(
      users.admin.token,
      "PATCH",
      `/rest/v1/deals?id=eq.${a.deal_id}`,
      {
        office_id: offices.mix,
      },
    );
    assert.equal(res.status, 403);
  });

  it("shows the workshop the tasks of every office with the office", async () => {
    const rows = (
      await rest(
        users.shop.token,
        "GET",
        `/rest/v1/production_orders?id=in.(${orderA},${orderB})&select=id,office_id`,
      )
    ).body;
    assert.equal(rows.find((r) => r.id === orderA).office_id, offices.brend);
    assert.equal(rows.find((r) => r.id === orderB).office_id, offices.mix);
  });

  it("shows a manager only the workshop tasks of the own office", async () => {
    const path = `/rest/v1/production_orders?id=in.(${orderA},${orderB})&select=id`;
    assert.deepEqual(ids(await rest(users.m1.token, "GET", path)), [orderA]);
    assert.deepEqual(ids(await rest(users.mixm.token, "GET", path)), [orderB]);
  });

  it("shows the installer the jobs of every office and a manager the own ones", async () => {
    assert.equal((await send("m1", a.deal_id, "signs")).status, 200);
    assert.equal((await send("mixm", b.deal_id, "signs")).status, 200);
    const all = (await rpc(users.inst.token, "list_installation_jobs", {}))
      .body;
    const jobA = all.find((j) => j.deal_id === a.deal_id);
    const jobB = all.find((j) => j.deal_id === b.deal_id);
    assert.equal(jobA?.office_id, offices.brend);
    assert.equal(jobB?.office_id, offices.mix);
    const own = (await rpc(users.mixm.token, "list_installation_jobs", {}))
      .body;
    assert.ok(own.some((j) => j.deal_id === b.deal_id));
    assert.ok(!own.some((j) => j.deal_id === a.deal_id));
  });

  it("keeps the partner links and their leads in the office of the partner", async () => {
    const partner = await rpc(users.mixhead.token, "save_lead_partner", {
      p_id: null,
      p_name: `Avito ${RUN}`,
      p_kind: "partner",
      p_source: "avito",
    });
    assert.equal(partner.status, 200, JSON.stringify(partner.body));
    const row = (
      await rest(
        SECRET,
        "GET",
        `/rest/v1/lead_partners?id=eq.${partner.body.id}&select=office_id`,
      )
    ).body[0];
    assert.equal(row.office_id, offices.mix);
    const lead = await rpc(SECRET, "intake_lead", {
      p_partner_code: partner.body.code,
      p_submission_id: `office-${RUN}-12345`,
      p_name: "Ivan",
      p_contact: "+7 900 111-22-33",
      p_description: "Sign for a cafe",
    });
    assert.equal(lead.status, 200, JSON.stringify(lead.body));
    const path = `/rest/v1/deals?id=eq.${lead.body.deal_id}&select=id,office_id`;
    assert.equal(
      (await rest(users.mixm.token, "GET", path)).body[0]?.office_id,
      offices.mix,
    );
    assert.deepEqual((await rest(users.m1.token, "GET", path)).body, []);
    // the other office does not see the link and cannot change it
    const seen = await rest(
      users.m1.token,
      "GET",
      `/rest/v1/lead_partners?id=eq.${partner.body.id}&select=id`,
    );
    assert.deepEqual(seen.body, []);
    const edit = await rpc(users.admin.token, "save_lead_partner", {
      p_id: partner.body.id,
      p_name: "Renamed",
      p_kind: "partner",
      p_source: "avito",
    });
    assert.equal(edit.status, 200);
  });

  it("does not let an office head edit the partner of another office", async () => {
    const partner = await rpc(users.admin.token, "save_lead_partner", {
      p_id: null,
      p_name: `First office ${RUN}`,
      p_kind: "partner",
      p_source: "partner",
      p_office_id: offices.brend,
    });
    assert.equal(partner.status, 200, JSON.stringify(partner.body));
    const edit = await rpc(users.mixhead.token, "save_lead_partner", {
      p_id: partner.body.id,
      p_name: "Taken over",
      p_kind: "partner",
      p_source: "partner",
    });
    assert.equal(edit.status, 404);
  });

  it("counts only the own office in the totals and lets the owner pick one", async () => {
    const own = (await rpc(users.mixm.token, "deals_finance_summary", {})).body;
    const picked = (
      await rpc(users.admin.token, "deals_finance_summary", {
        p_office_id: offices.mix,
      })
    ).body;
    assert.equal(own.total_count, picked.total_count);
    const all = (await rpc(users.admin.token, "deals_finance_summary", {}))
      .body;
    assert.ok(all.total_count > picked.total_count);
  });

  it("lists in the directory the own office and the people who work for every office", async () => {
    const list = (await rpc(users.mixm.token, "list_staff_directory", {})).body;
    assert.ok(list.some((p) => p.id === users.mixhead.salesId));
    assert.ok(!list.some((p) => p.id === users.m1.salesId));
  });

  it("lets only the administrator put a person into an office", async () => {
    const res = await rpc(users.m1.token, "set_staff_office", {
      p_sales_id: users.m2.salesId,
      p_office_id: offices.mix,
    });
    assert.equal(res.status, 403);
  });
});

describe("the head of an office manages the people of that office", () => {
  const setRoles = (actor, target, roles) =>
    rpc(users[actor].token, "set_staff_roles", {
      p_sales_id: users[target].salesId,
      p_roles: roles,
    });

  it("lets the head of an office give the roles of the office to a person of that office", async () => {
    const res = await setRoles("mixhead", "mixm", ["manager", "designer"]);
    assert.equal(res.status, 204, JSON.stringify(res.body));
    const back = await setRoles("mixhead", "mixm", ["manager"]);
    assert.equal(back.status, 204, JSON.stringify(back.body));
  });

  it("refuses the head of an office the people of another office and their own roles", async () => {
    assert.equal((await setRoles("mixhead", "m1", ["manager"])).status, 403);
    assert.equal(
      (await setRoles("mixhead", "mixhead", ["manager"])).status,
      403,
    );
  });

  it("refuses the head of an office the roles that belong to the company", async () => {
    for (const role of ["owner", "shop_signs", "installer"]) {
      const res = await setRoles("mixhead", "mixm", [role]);
      assert.equal(res.status, 403, role);
    }
  });

  it("does not give the administrator flag to the head of an office", async () => {
    const res = await rest(
      users.mixhead.token,
      "GET",
      `/rest/v1/sales?id=eq.${users.mixhead.salesId}&select=administrator`,
    );
    assert.equal(res.body[0].administrator, false);
  });

  it("keeps the managers from handing out roles", async () => {
    assert.equal((await setRoles("mixm", "mixm", ["office_head"])).status, 403);
  });

  it("shows the head of an office only the people of the own office and the shared staff", async () => {
    const res = await rest(
      users.mixhead.token,
      "GET",
      "/rest/v1/sales?select=id,office_id&limit=200",
    );
    assert.equal(res.status, 200);
    assert.ok(res.body.some((p) => p.id === users.mixm.salesId));
    assert.ok(
      res.body.every(
        (p) => p.office_id === null || p.office_id === offices.mix,
      ),
    );
  });
});
