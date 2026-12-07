import { test } from "node:test";
import assert from "node:assert/strict";
import { createBankingSession, offerCatalog, runBankingTool } from "../banking-tools.mjs";

const customers = [
  {
    id: "cust-1001",
    name: "Abdullah Salem",
    nationalId: "1234567890",
    pin: "4321",
    accountNumber: "SA-001-4581",
    balance: "18,750.40 SAR",
    cardStatus: "Active",
    lastTransactions: ["Salary deposit: 12,000 SAR"],
  },
];

function verifiedSession() {
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: "1234567890" });
  const result = runBankingTool(session, customers, "verify_pin", { pin: "4321" });
  assert.equal(result.verified, true);
  return session;
}

test("account data is hidden until the National ID and PIN are verified", () => {
  const session = createBankingSession();
  assert.match(runBankingTool(session, customers, "get_account_info", { field: "balance" }).error, /not verified/);
  assert.match(runBankingTool(session, customers, "get_offers").error, /not verified/);
});

test("verification greets the customer by name", () => {
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: "١٢٣٤٥٦٧٨٩٠" });
  const result = runBankingTool(session, customers, "verify_pin", { pin: "4321" });
  assert.equal(result.name, "Abdullah Salem");
  assert.match(result.message, /Abdullah Salem/);
});

test("three wrong PINs transfer the caller to an employee", () => {
  const session = createBankingSession();
  runBankingTool(session, customers, "verify_national_id", { national_id: "1234567890" });
  runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  const third = runBankingTool(session, customers, "verify_pin", { pin: "0000" });
  assert.equal(third.transferred, true);
  assert.equal(session.transferred, true);
});

test("offers are hidden while the catalog has no approved terms", () => {
  const session = verifiedSession();
  assert.ok(offerCatalog.every((offer) => !offer.approved), "catalog must ship unapproved");
  const result = runBankingTool(session, customers, "get_offers");
  assert.deepEqual(result.offers, []);
  assert.match(result.message, /No offers/);
});

test("approved offers are listed and an accepted offer is recorded", () => {
  const session = verifiedSession();
  const offer = offerCatalog[0];
  const original = offer.approved;
  const recorded = [];
  try {
    offer.approved = true;
    offer.terms = "Test terms approved by the bank";
    const list = runBankingTool(session, customers, "get_offers");
    assert.equal(list.offers.length, 1);
    assert.equal(list.offers[0].terms, "Test terms approved by the bank");

    const result = runBankingTool(session, customers, "request_offer", { offer_id: offer.id }, {
      onOfferRequest: (record) => recorded.push(record),
    });
    assert.equal(result.recorded, true);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].customerId, "cust-1001");
    assert.equal(recorded[0].offerId, offer.id);
  } finally {
    offer.approved = original;
    offer.terms = "";
  }
});

test("an offer cannot be requested before verification or if not approved", () => {
  const session = createBankingSession();
  assert.match(runBankingTool(session, customers, "request_offer", { offer_id: offerCatalog[0].id }).error, /not verified/);
  const verified = verifiedSession();
  assert.match(runBankingTool(verified, customers, "request_offer", { offer_id: offerCatalog[0].id }).error, /not available/);
});
