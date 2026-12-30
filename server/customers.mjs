import { digitsOnly } from "../banking-tools.mjs";
import { hashSecret } from "./auth.mjs";

const cardStatuses = ["Active", "Blocked", "Expired"];

export const demoCustomers = () => [
  { id: "cust-1001", name: "Abdullah Salem", nationalId: "1234567890", pin: "4321", accountNumber: "SA-001-4581", balance: "18,750.40 SAR", cardStatus: "Active", lastTransactions: ["Salary deposit: 12,000 SAR", "Grocery payment: 248.90 SAR", "Telecom bill: 89 SAR"] },
  { id: "cust-1002", name: "Maha Alharbi", nationalId: "2233445566", pin: "1122", accountNumber: "SA-002-7720", balance: "6,420.15 SAR", cardStatus: "Active", lastTransactions: ["ATM withdrawal: 500 SAR", "Online purchase: 319 SAR", "Transfer received: 1,000 SAR"] },
];

// Replace readable PINs from earlier versions with hashes.
export function hashStoredPins(customers) {
  let changed = false;
  for (const customer of customers) {
    if (customer.pin === undefined) continue;
    if (customer.pin) customer.pinHash = hashSecret(String(customer.pin));
    delete customer.pin;
    changed = true;
  }
  return changed;
}

// Never send the PIN or the full National ID to the browser.
export function publicCustomer(customer) {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone || "",
    nationalId: customer.nationalId ? `••••••${customer.nationalId.slice(-4)}` : "",
    accountNumber: customer.accountNumber,
    balance: customer.balance,
    cardStatus: customer.cardStatus,
    lastTransactions: customer.lastTransactions,
    offers: customer.offers || [],
    hasPin: Boolean(customer.pinHash),
  };
}

function parseBalance(value) {
  const number = typeof value === "number" ? value : Number(String(value).replace(/[^\d.-]/g, "") || NaN);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000_000) return null;
  return `${number.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} SAR`;
}

// Returns the updated record and a list of error codes, one per wrong field.
export function applyCustomerForm(customer, body, customers) {
  const next = { ...customer };
  const errors = [];
  const text = (value) => String(value ?? "").trim();

  if (body.name !== undefined) {
    next.name = text(body.name);
    if (next.name.length < 2 || next.name.length > 80) errors.push("name_length");
  }
  if (body.phone !== undefined) {
    next.phone = text(body.phone);
    if (next.phone && !/^\+?[\d\s-]{7,20}$/.test(next.phone)) errors.push("phone_format");
  }
  if (body.accountNumber !== undefined) {
    next.accountNumber = text(body.accountNumber).toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(next.accountNumber)) errors.push("account_format");
  }
  if (body.balance !== undefined) {
    const balance = parseBalance(body.balance);
    if (balance) next.balance = balance;
    else errors.push("balance_format");
  }
  if (body.cardStatus !== undefined) {
    if (cardStatuses.includes(body.cardStatus)) next.cardStatus = body.cardStatus;
    else errors.push("card_status");
  }
  if (body.lastTransactions !== undefined) {
    const items = Array.isArray(body.lastTransactions) ? body.lastTransactions.map(text).filter(Boolean) : [];
    if (items.length > 5 || items.some((item) => item.length > 120)) errors.push("transactions_limit");
    else next.lastTransactions = items;
  }
  if (body.nationalId !== undefined) {
    const id = digitsOnly(body.nationalId);
    if (id.length !== 10) errors.push("national_id_format");
    else if (customers.some((item) => item.id !== customer.id && item.nationalId === id)) errors.push("national_id_used");
    else next.nationalId = id;
  }
  if (body.offers !== undefined) {
    const offers = (Array.isArray(body.offers) ? body.offers : []).map((offer, index) => ({
      id: text(offer?.id) || `${customer.id}-offer-${Date.now()}-${index + 1}`, title: text(offer?.title), terms: text(offer?.terms),
    }));
    if (offers.length > 6 || offers.some((offer) => !offer.title || !offer.terms || offer.title.length + offer.terms.length > 200)) errors.push("offers_limit");
    else next.offers = offers;
  }
  // An empty PIN means "keep the current PIN".
  if (text(body.pin)) {
    const pin = digitsOnly(body.pin);
    if (pin.length !== 4) errors.push("pin_format");
    else next.pinHash = hashSecret(pin);
  }
  return { next, errors };
}
