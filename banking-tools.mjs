// Tools the live voice agent can call. The model never receives customer data
// on its own: it only gets what these tools return, from the same customer list
// that the Customer Data page edits. Account details and offers are released only
// after the National ID and PIN have been verified for this call.

export const maxAttempts = 3;

const demoProducts = [
  {
    title: "Personal finance",
    amount: [10000, 100000, 5000],
    months: [12, 24, 36, 48, 60],
    rate: [4.5, 7.5],
  },
  {
    title: "Auto finance",
    amount: [30000, 150000, 5000],
    months: [24, 36, 48, 60],
    rate: [4, 6.5],
  },
  {
    title: "Premium credit card",
    limit: [10000, 40000, 5000],
    cashback: [1, 2],
  },
];

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(list) {
  return list[randomInt(0, list.length - 1)];
}

function randomStep(min, max, step) {
  return randomInt(Math.ceil(min / step), Math.floor(max / step)) * step;
}

function randomRate([min, max]) {
  return (Math.round((min + Math.random() * (max - min)) * 10) / 10).toFixed(1);
}

function demoTerms(product) {
  if (product.limit) {
    const [min, max, step] = product.limit;
    return `Credit limit up to ${randomStep(min, max, step).toLocaleString("en-US")} SAR · ${randomRate(product.cashback)}% cashback · no annual fee in the first year`;
  }
  const [min, max, step] = product.amount;
  const amount = randomStep(min, max, step).toLocaleString("en-US");
  const months = pick(product.months);
  return `Up to ${amount} SAR · ${months} months · ${randomRate(product.rate)}% profit rate · no processing fee`;
}

// Demo offers for a customer. Employees can replace them from the Customer Data page.
export function randomDemoOffers(customerId) {
  const count = randomInt(2, 3);
  const shuffled = [...demoProducts].sort(() => Math.random() - 0.5).slice(0, count);
  return shuffled.map((product, index) => ({
    id: `${customerId}-offer-${index + 1}`,
    title: product.title,
    terms: demoTerms(product),
  }));
}

export const bankingToolDeclarations = [
  {
    name: "verify_national_id",
    description: "Look up a customer by the 10-digit National ID the caller says. Call this before asking for the PIN.",
    parameters: {
      type: "OBJECT",
      properties: {
        national_id: { type: "STRING", description: "The 10 National ID digits, digits only." },
      },
      required: ["national_id"],
    },
  },
  {
    name: "verify_pin",
    description: "Check the 4-digit PIN for the National ID verified in the previous step.",
    parameters: {
      type: "OBJECT",
      properties: {
        pin: { type: "STRING", description: "The 4 PIN digits, digits only." },
      },
      required: ["pin"],
    },
  },
  {
    name: "get_account_info",
    description: "Read one detail of the verified customer's account. Only works after verify_pin succeeded.",
    parameters: {
      type: "OBJECT",
      properties: {
        field: {
          type: "STRING",
          enum: ["name", "balance", "transactions", "card_status", "account_number"],
        },
      },
      required: ["field"],
    },
  },
  {
    name: "get_offers",
    description: "List the offers available to the verified customer. Only after verify_pin succeeded, and only when the customer shows interest.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "request_offer",
    description: "Record that the verified customer accepted an offer. Call only after the customer clearly agrees to it.",
    parameters: {
      type: "OBJECT",
      properties: {
        offer_id: { type: "STRING", description: "The id of an offer returned by get_offers." },
      },
      required: ["offer_id"],
    },
  },
  {
    name: "transfer_to_employee",
    description: "Transfer the caller to a bank employee. Use after too many failed attempts, or when the caller asks for a person or has an issue you cannot resolve.",
    parameters: { type: "OBJECT", properties: {} },
  },
];

const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
const easternDigits = "۰۱۲۳۴۵۶۷۸۹";

export function digitsOnly(text) {
  return String(text ?? "")
    .replace(/[٠-٩۰-۹]/g, (digit) => {
      const arabic = arabicDigits.indexOf(digit);
      return arabic >= 0 ? String(arabic) : String(easternDigits.indexOf(digit));
    })
    .replace(/\D/g, "");
}

export function createBankingSession() {
  return { pendingId: null, verifiedId: null, attempts: 0, transferred: false };
}

function recordFailure(session, result) {
  session.attempts += 1;
  if (session.attempts >= maxAttempts) {
    session.transferred = true;
    return {
      ...result,
      transferred: true,
      instruction: "Three failed attempts. Tell the caller you will transfer them to a bank employee, then call transfer_to_employee.",
    };
  }
  return { ...result, attemptsLeft: maxAttempts - session.attempts };
}

// ctx.onOfferRequest(record) is called when a verified customer accepts an offer.
// ctx.checkPin(customer, pin) compares a spoken PIN with the stored one.
export function runBankingTool(session, customers, name, args = {}, ctx = {}) {
  // After three failures nothing can unlock this call, not even the right PIN.
  if (name.startsWith("verify_") && session.attempts >= maxAttempts) {
    return { verified: false, transferred: true, message: "Verification is locked for this call. Transfer the caller to an employee." };
  }

  if (name === "verify_national_id") {
    const id = digitsOnly(args.national_id);
    const customer = customers.find((item) => item.nationalId === id);
    if (!customer) return recordFailure(session, { found: false, message: "No account matches this National ID." });
    session.pendingId = customer.id;
    session.verifiedId = null;
    return { found: true, message: "Account found. Ask the caller for the 4-digit PIN." };
  }

  if (name === "verify_pin") {
    const customer = customers.find((item) => item.id === session.pendingId);
    if (!customer) return { verified: false, message: "Ask for the National ID first." };
    const pin = digitsOnly(args.pin);
    if (ctx.checkPin ? ctx.checkPin(customer, pin) : pin === customer.pin) {
      session.verifiedId = customer.id;
      session.pendingId = null;
      session.attempts = 0;
      return {
        verified: true,
        name: customer.name,
        message: `Identity verified. Greet the caller by name (${customer.name}) and ask how you can help.`,
      };
    }
    return recordFailure(session, { verified: false, message: "The PIN is incorrect." });
  }

  if (name === "get_account_info") {
    const customer = customers.find((item) => item.id === session.verifiedId);
    if (!customer) return { error: "Identity is not verified. Do not reveal any account data." };
    const values = {
      name: customer.name,
      balance: customer.balance,
      transactions: customer.lastTransactions,
      card_status: customer.cardStatus,
      account_number: customer.accountNumber,
    };
    if (!Object.prototype.hasOwnProperty.call(values, args.field)) return { error: "Unknown field." };
    return { [args.field]: values[args.field] };
  }

  if (name === "get_offers") {
    const customer = customers.find((item) => item.id === session.verifiedId);
    if (!customer) return { error: "Identity is not verified. Do not mention offers." };
    const offers = (customer.offers || []).map(({ id, title, terms }) => ({ id, title, terms }));
    if (offers.length === 0) {
      return { offers: [], message: "No offers are available right now. Do not mention any product or rate." };
    }
    return { offers, message: "Present at most one offer, using only these exact terms." };
  }

  if (name === "request_offer") {
    const customer = customers.find((item) => item.id === session.verifiedId);
    if (!customer) return { error: "Identity is not verified." };
    const offer = (customer.offers || []).find((item) => item.id === args.offer_id);
    if (!offer) return { error: "That offer is not available for this customer." };
    const record = {
      reference: `OFR-${Date.now()}`,
      customerId: customer.id,
      offerId: offer.id,
      title: offer.title,
      createdAt: new Date().toISOString(),
    };
    ctx.onOfferRequest?.(record);
    return { recorded: true, reference: record.reference, message: "Tell the caller a bank employee will contact them to complete the request." };
  }

  if (name === "transfer_to_employee") {
    session.transferred = true;
    return { transferred: true };
  }

  return { error: `Unknown tool: ${name}` };
}
