// Tools the live voice agent can call. The model never receives customer data
// on its own: it only gets what these tools return, from the same customer list
// that the Customer Data page edits. Account details are released only after the
// National ID and PIN have been verified for this call.

export const maxAttempts = 3;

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
    name: "transfer_to_employee",
    description: "Transfer the caller to a bank employee. Use after too many failed attempts or when the caller asks for a human.",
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

export function runBankingTool(session, customers, name, args = {}) {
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
      return { verified: true, name: customer.name, message: "Identity verified. The caller may now ask about the account." };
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

  if (name === "transfer_to_employee") {
    session.transferred = true;
    return { transferred: true };
  }

  return { error: `Unknown tool: ${name}` };
}
