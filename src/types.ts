export type Role = "admin" | "employee";
export type Availability = "available" | "busy" | "offline";
export type User = { id: string; name: string; login: string; role: Role; department: string; status: Availability; mustChangePassword: boolean; demo: boolean; voiceReady: boolean };
export type Teammate = Pick<User, "id" | "name" | "department" | "status">;
export type Employee = Teammate & { login: string; role: Role; languages: string; active: boolean; pending: boolean; openCases: number; openTickets: number; resolved: number };

export type CardStatus = "Active" | "Blocked" | "Expired";
export type Offer = { id: string; title: string; terms: string };
export type Customer = {
  id: string; name: string; phone: string; nationalId: string; accountNumber: string; balance: string; cardStatus: CardStatus;
  lastTransactions: string[]; offers: Offer[]; hasPin: boolean;
};
export type OfferRequest = { reference: string; customerId: string; customerName: string | null; title: string; createdAt: string; callId?: string; status: "new" | "contacted" | "closed" };

export type CallStatus = "live" | "ai_resolved" | "waiting" | "in_progress" | "resolved" | "incomplete" | "failed";
export type Call = {
  id: string; startedAt: string; endedAt: string | null; durationSec: number; customerId: string | null; customerName: string | null; claimedName: string | null;
  dialect: string; language: "ar" | "en" | "mixed" | null; status: CallStatus; topics: string[]; offers: string[];
  transferReason: "requested" | "verification_failed" | "staff" | null; transferredAt: string | null; ownerId: string | null; ownerName: string | null; note: string; hasTranscript: boolean;
};
export type Line = { role: "caller" | "agent"; at: string; text: string; hidden?: boolean };
export type CallDetail = { call: Call; transcript: Line[]; customer: Pick<Customer, "id" | "name" | "phone" | "accountNumber" | "cardStatus"> | null; tickets: Ticket[]; offers: OfferRequest[] };

export type TicketStatus = "open" | "in_progress" | "closed";
export type Priority = "high" | "medium" | "low";
export type Ticket = {
  id: string; title: string; description: string; priority: Priority; status: TicketStatus; ownerId: string | null; ownerName: string | null; dueAt: string | null;
  callId: string | null; customerId: string | null; customerName: string | null; createdAt: string; notes: { byName: string | null; at: string; text: string }[];
};
export type Settings = { retentionDays: number; storeTranscripts: boolean; dialect: string };
export type Stage = "identity" | "pin" | "service" | "handoff";
