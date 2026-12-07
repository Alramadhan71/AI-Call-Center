// Tools the live voice agent can call. The model never receives customer data
// on its own: it only gets what these tools return, from the same customer list
// that the Customer Data page edits. Account details and offers are released only
// after the National ID and PIN have been verified for this call.

export const maxAttempts = 3;

// Offers come only from this catalog. An offer is shown to customers only when
// `approved` is true, i.e. the bank has confirmed its real terms. Until then the
// agent says no offers are available and never invents rates or amounts.
export const offerCatalog = [
  {
    id: "personal-loan",
    title: "Personal finance",
    summary: "Personal finance with a fixed monthly installment.",
    terms: "",
    approved: false,
  },
  {
    id: "auto-finance",
    title: "Auto finance",
    summary: "Vehicle financing with flexible repayment periods.",
    terms: "",
    approved: false,
  },
  {
    id: "premium-card",
    title: "Premium credit card",
    summary: "Credit card with travel and shopping benefits.",
    terms: "",
    approved: false,
  },
];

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
    description: "List the bank offers currently available to the verified customer. Only after verify_pin succeeded, and only when the customer shows interest.",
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
export function runBankingTool(session, customers, name, args = {}, ctx = {}) {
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
    if (digitsOnly(args.pin) === customer.pin) {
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
    if (!session.verifiedId) return { error: "Identity is not verified. Do not mention offers." };
    const offers = offerCatalog
      .filter((offer) => offer.approved)
      .map(({ id, title, summary, terms }) => ({ id, title, summary, terms }));
    if (offers.length === 0) {
      return { offers: [], message: "No offers are available right now. Do not mention any product or rate." };
    }
    return { offers, message: "Present at most one offer, using only these terms." };
  }

  if (name === "request_offer") {
    if (!session.verifiedId) return { error: "Identity is not verified." };
    const offer = offerCatalog.find((item) => item.id === args.offer_id && item.approved);
    if (!offer) return { error: "That offer is not available." };
    const record = {
      reference: `OFR-${Date.now()}`,
      customerId: session.verifiedId,
      offerId: offer.id,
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
