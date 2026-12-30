import { test } from "node:test";
import assert from "node:assert/strict";
import { createBankingSession, randomDemoOffers, runBankingTool } from "../banking-tools.mjs";

function makeCustomers() {
  return [
    {
      id: "cust-1001",
      name: "Abdullah Salem",
      nationalId: "1234567890",
      pin: "4321",
      accountNumber: "SA-001-4581",
      balance: "18,750.40 SAR",
      cardStatus: "Active",
      lastTransactions: ["Salary deposit: 12,000 SAR"],
      offers: [{ id: "cust-1001-offer-1", title: "Personal finance", terms: "Up to 40,000 SAR · 24 months · 5.5% profit rate" }],
    },
    {
      id: "cust-1002",
      name: "Maha Alharbi",
      nationalId: "2233445566",
      pin: "1122",
      accountNumber: "SA-002-7720",
      balance: "6,420.15 SAR",
      cardStatus: "Active",
      lastTransactions: [],
      offers: [],
    },
  ];
}

function verified(customers, nationalId, pin) {
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: nationalId });
  assert.equal(runBankingTool(session, customers, "verify_pin", { pin }).verified, true);
  return session;
}

test("account data and offers are hidden until verification", () => {
  const customers = makeCustomers();
  const session = createBankingSession();
  assert.match(runBankingTool(session, customers, "get_account_info", { field: "balance" }).error, /not verified/);
  assert.match(runBankingTool(session, customers, "get_offers").error, /not verified/);
});

test("verification greets the customer by name, Arabic digits accepted", () => {
  const customers = makeCustomers();
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: "١٢٣٤٥٦٧٨٩٠" });
  const result = runBankingTool(session, customers, "verify_pin", { pin: "٤٣٢١" });
  assert.equal(result.name, "Abdullah Salem");
  assert.match(result.message, /Abdullah Salem/);
});

test("each customer sees only their own offers", () => {
  const customers = makeCustomers();
  const first = verified(customers, "1234567890", "4321");
  const listed = runBankingTool(first, customers, "get_offers");
  assert.equal(listed.offers.length, 1);
  assert.equal(listed.offers[0].title, "Personal finance");

  const second = verified(customers, "2233445566", "1122");
  assert.deepEqual(runBankingTool(second, customers, "get_offers").offers, []);
});

test("an accepted offer is recorded for the right customer", () => {
  const customers = makeCustomers();
  const session = verified(customers, "1234567890", "4321");
  const recorded = [];
  const result = runBankingTool(session, customers, "request_offer", { offer_id: "cust-1001-offer-1" }, {
    onOfferRequest: (record) => recorded.push(record),
  });
  assert.equal(result.recorded, true);
  assert.equal(recorded[0].customerId, "cust-1001");
  assert.equal(recorded[0].title, "Personal finance");
});

test("a customer cannot request another customer's offer", () => {
  const customers = makeCustomers();
  customers[1].offers = [{ id: "cust-1002-offer-1", title: "Auto finance", terms: "Up to 90,000 SAR" }];
  const session = verified(customers, "1234567890", "4321");
  assert.match(runBankingTool(session, customers, "request_offer", { offer_id: "cust-1002-offer-1" }).error, /not available/);
});

test("three wrong PINs transfer the caller to an employee", () => {
  const customers = makeCustomers();
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: "1234567890" });
  runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  const third = runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  assert.equal(third.transferred, true);
  assert.equal(session.transferred, true);
});

test("demo offers are generated with two or three offers and real-looking terms", () => {
  for (let run = 0; run < 20; run += 1) {
    const offers = randomDemoOffers("cust-test");
    assert.ok(offers.length >= 2 && offers.length <= 3);
    for (const offer of offers) {
      assert.ok(offer.id.startsWith("cust-test-offer-"));
      assert.ok(offer.title.length > 0);
      assert.match(offer.terms, /SAR/);
    }
  }
});

test("the right PIN cannot unlock a call after three failures", () => {
  const customers = makeCustomers();
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: "1234567890" });
  for (let attempt = 0; attempt < 3; attempt += 1) runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  assert.equal(runBankingTool(session, customers, "verify_pin", { pin: "4321" }).verified, false);
  assert.match(runBankingTool(session, customers, "get_account_info", { field: "balance" }).error, /not verified/);
});
