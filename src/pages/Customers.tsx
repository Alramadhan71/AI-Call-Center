import { ArrowLeft, ArrowRight, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, codesOf, useApi } from "../api";
import { clock, useI18n } from "../i18n";
import { navigate } from "../router";
import type { Call, CardStatus, Customer, Offer, OfferRequest } from "../types";
import { Avatar, Badge, CallBadge, Empty, Field, Form, Link, Loaded, PageHead, SearchBox, Segmented, Select, Sheet, Tone, useCallText, useToast } from "../ui";

const cardStatuses: CardStatus[] = ["Active", "Blocked", "Expired"];
const cardTones: Record<CardStatus, Tone> = { Active: "green", Blocked: "red", Expired: "amber" };
type Requests = { requests: OfferRequest[] };

// Transactions are stored as "Description: amount", the form the agent reads.
function splitTransaction(text: string) {
  const at = text.lastIndexOf(":");
  return at < 0 ? { what: text, amount: "" } : { what: text.slice(0, at).trim(), amount: text.slice(at + 1).trim() };
}

export function CustomersPage({ id, query }: { id: string; query: URLSearchParams }) {
  const { t, code, lang } = useI18n();
  const from = useApi<{ customers: Customer[] }>("/api/customers");
  const requests = useApi<Requests>("/api/offer-requests", 30);
  const [search, setSearch] = useState("");
  const [card, setCard] = useState("");
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const showRequests = query.get("show") === "requests";
  const fresh = requests.data?.requests.filter((item) => item.status === "new").length ?? 0;
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;

  return (
    <>
      <PageHead title={t("nav.customers")} lead={t("cu.lead")}><button className="button primary" onClick={() => setEditing("new")}><Plus size={18} /> {t("cu.add")}</button></PageHead>
      <Segmented label={t("nav.customers")} value={showRequests ? "requests" : "records"} onChange={(value) => navigate(value === "requests" ? "/customers?show=requests" : "/customers")} options={[{ value: "records", label: t("nav.customers") }, { value: "requests", label: <>{t("cu.requests")}{fresh > 0 && <b className="count">{fresh}</b>}</> }]} />
      {showRequests ? <RequestsPanel from={requests} /> : (
        <Loaded from={from}>
          {({ customers }) => {
            const visible = customers.filter((item) => (!card || item.cardStatus === card) && `${item.name} ${item.accountNumber} ${item.phone}`.toLowerCase().includes(search.trim().toLowerCase()));
            const selected = customers.find((item) => item.id === id);
            const preview = selected ?? visible[0];
            if (!customers.length) return <section className="panel"><Empty title={t("cu.empty")} text={t("cu.emptyText")} /></section>;
            return (
              <div className={selected ? "split master chosen" : "split master"}>
                <section className="panel masterList">
                  <SearchBox value={search} onChange={setSearch} placeholder={t("cu.search")} />
                  <Select bare label={t("cu.card")} value={card} onChange={setCard} options={[["", `${t("cu.card")}: ${t("ui.all")}`], ...cardStatuses.map((item): [string, string] => [item, code("cu", item)])]} />
                  {visible.length === 0 && <p className="muted">{t("cu.noMatch")}</p>}
                  {visible.map((item) => (
                    <Link key={item.id} to={`/customers/${item.id}`} current={item.id === preview?.id} className="row"><Avatar name={item.name} /><span className="rowText"><strong dir="auto">{item.name}</strong><small><bdi>{item.accountNumber}</bdi></small></span>{item.cardStatus !== "Active" && <Badge tone={cardTones[item.cardStatus]}>{code("cu", item.cardStatus)}</Badge>}</Link>
                  ))}
                </section>
                <div className="masterDetail">
                  {preview ? <><Link to="/customers" className="backLink narrowOnly"><Back size={18} /> {t("nav.customers")}</Link><Record key={preview.id} customer={preview} requests={requests} onEdit={() => setEditing(preview)} /></> : <section className="panel"><Empty title={t("cu.pick")} /></section>}
                </div>
              </div>
            );
          }}
        </Loaded>
      )}
      {editing && <CustomerSheet customer={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={async (saved) => { await from.reload(); navigate(`/customers/${saved.id}`); }} />}
    </>
  );
}

function Record({ customer, requests, onEdit }: { customer: Customer; requests: ReturnType<typeof useApi<Requests>>; onEdit: () => void }) {
  const { t, code, when } = useI18n();
  const { topics } = useCallText();
  const calls = useApi<{ calls: Call[] }>(`/api/calls?customer=${customer.id}`);
  const own = requests.data?.requests.filter((item) => item.customerId === customer.id) ?? [];
  return (
    <div className="record">
      <section className="panel recordHead">
        <div>
          <div className="person"><Avatar name={customer.name} /><div><h2 dir="auto">{customer.name}</h2><small><bdi>{customer.accountNumber}</bdi></small></div></div>
          <div className="caseActions">
            {customer.phone && <a className="button primary" href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`}><Phone size={17} /> <bdi>{customer.phone}</bdi></a>}
            <button className="button" onClick={onEdit}><Pencil size={16} /> {t("ui.edit")}</button>
          </div>
        </div>
        <div className="balance"><span>{t("cu.balance")}</span><strong><bdi>{customer.balance}</bdi></strong><Badge tone={cardTones[customer.cardStatus]}>{t("cu.card")}: {code("cu", customer.cardStatus)}</Badge></div>
      </section>
      <section className="panel"><h2>{t("cu.calls")}</h2><Loaded from={calls}>{(data) => data.calls.length === 0 ? <p className="muted">{t("cu.noCalls")}</p> : <div>{data.calls.slice(0, 6).map((call) => <Link key={call.id} to={`/calls/${call.id}`} className="row"><span className="rowText"><strong>{topics(call)}</strong><small>{when(call.startedAt)} · <bdi>{clock(call.durationSec)}</bdi></small></span><CallBadge status={call.status} /></Link>)}</div>}</Loaded></section>
      <section className="panel">
        <h2>{t("cu.transactions")}</h2>
        {customer.lastTransactions.length === 0 ? <p className="muted">{t("cu.noTransactions")}</p>
          : <ul className="ledger">{customer.lastTransactions.map((item, index) => { const { what, amount } = splitTransaction(item); return <li key={index}><span dir="auto">{what}</span><bdi>{amount}</bdi></li>; })}</ul>}
        <h2 className="second">{t("cu.verify")}</h2>
        <dl className="pairsList"><div><dt>{t("cu.nationalId")}</dt><dd><bdi>{customer.nationalId}</bdi></dd></div><div><dt>{t("cu.pin")}</dt><dd>{t(customer.hasPin ? "cu.pinSet" : "cu.pinMissing")}</dd></div></dl>
      </section>
      <section className="panel">
        <h2>{t("cu.offers")}</h2>
        {customer.offers.length === 0 && <p className="muted">{t("cu.noOffers")}</p>}
        <ul className="offers">{customer.offers.map((offer) => <li key={offer.id}><strong dir="auto">{offer.title}</strong><p dir="auto">{offer.terms}</p></li>)}</ul>
        {own.length > 0 && <><h2 className="second">{t("cu.requests")}</h2><RequestRows items={own} onChange={requests.reload} /></>}
      </section>
    </div>
  );
}

function RequestsPanel({ from }: { from: ReturnType<typeof useApi<Requests>> }) {
  const { t } = useI18n();
  return <section className="panel stack"><p className="muted">{t("cu.requestsText")}</p><Loaded from={from}>{({ requests }) => (requests.length ? <RequestRows items={requests} onChange={from.reload} named /> : <Empty title={t("cu.noRequests")} />)}</Loaded></section>;
}

function RequestRows({ items, onChange, named }: { items: OfferRequest[]; onChange: () => Promise<void>; named?: boolean }) {
  const { t, code, when } = useI18n();
  const toast = useToast();
  async function setStatus(item: OfferRequest, status: string) {
    try {
      await api(`/api/offer-requests/${item.reference}`, "PATCH", { status });
      await onChange();
      toast(t("offer.saved"), { undo: () => void setStatus({ ...item, status: status as OfferRequest["status"] }, item.status) });
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
    }
  }
  return (
    <div>{items.map((item) => (
      <div key={item.reference} className="row still"><span className="rowText"><strong dir="auto">{item.title}</strong><small>{named && item.customerName && <><Link to={`/customers/${item.customerId}`}><span dir="auto">{item.customerName}</span></Link> · </>}{when(item.createdAt)}{item.callId && <> · <Link to={`/calls/${item.callId}`}><bdi>{item.callId}</bdi></Link></>}</small></span>
        <Select bare label={`${t("calls.status")} ${item.title}`} value={item.status} onChange={(value) => void setStatus(item, value)} options={(["new", "contacted", "closed"] as const).map((status) => [status, code("offer", status)])} /></div>
    ))}</div>
  );
}

function CustomerSheet({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: (customer: Customer) => Promise<void> }) {
  const { t, code } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({
    name: customer?.name ?? "", phone: customer?.phone ?? "", accountNumber: customer?.accountNumber ?? "", balance: customer ? customer.balance.replace(/[^\d.]/g, "") : "0",
    cardStatus: customer?.cardStatus ?? "Active", nationalId: "", pin: "",
  });
  const [transactions, setTransactions] = useState(() => (customer?.lastTransactions ?? []).map(splitTransaction));
  const [offers, setOffers] = useState<Offer[]>(customer?.offers ?? []);
  const set = (key: keyof typeof form) => (value: string) => setForm((old) => ({ ...old, [key]: value }));
  const text = (key: keyof typeof form) => ({ value: form[key], onChange: (event: { target: { value: string } }) => set(key)(event.target.value) });
  const change = <T,>(list: T[], index: number, part: Partial<T>) => list.map((item, at) => (at === index ? { ...item, ...part } : item));

  async function save() {
    const { nationalId, pin, ...rest } = form;
    const body = {
      ...rest, ...(nationalId.trim() ? { nationalId } : {}), ...(pin.trim() ? { pin } : {}),
      lastTransactions: transactions.filter((item) => item.what.trim()).map((item) => (item.amount.trim() ? `${item.what.trim()}: ${item.amount.trim()}` : item.what.trim())),
      offers,
    };
    const saved = await api<{ customer: Customer }>(customer ? `/api/customers/${customer.id}` : "/api/customers", customer ? "PUT" : "POST", body);
    await onSaved(saved.customer);
    onClose();
    toast(t("cu.saved", { name: saved.customer.name }));
  }

  return (
    <Sheet title={customer?.name ?? t("cu.new")} onClose={onClose}>
      <Form onSubmit={save} onCancel={onClose}>
        <Field label={t("cu.name")}><input dir="auto" {...text("name")} minLength={2} maxLength={80} required /></Field>
        <Field label={`${t("cu.phone")} (${t("ui.optional")})`}><input dir="ltr" type="tel" {...text("phone")} maxLength={20} placeholder="+966 5X XXX XXXX" /></Field>
        <Field label={t("cu.account")}><input dir="ltr" {...text("accountNumber")} maxLength={20} placeholder="SA-003-0001" required /></Field>
        <Field label={t("cu.balanceSar")}><input dir="ltr" type="number" min="0" step="0.01" {...text("balance")} required /></Field>
        <Field label={t("cu.nationalId")} hint={customer ? t("cu.keep") : t("cu.digits10")}><input dir="ltr" inputMode="numeric" autoComplete="off" maxLength={10} placeholder={customer?.nationalId} {...text("nationalId")} required={!customer} /></Field>
        <Field label={t("cu.pin")} hint={customer?.hasPin ? t("cu.keep") : t("cu.digits4")}><input dir="ltr" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} {...text("pin")} required={!customer} /></Field>
        <Select label={t("cu.card")} value={form.cardStatus} onChange={set("cardStatus")} options={cardStatuses.map((item) => [item, code("cu", item)])} />
        <fieldset className="wide">
          <legend>{t("cu.transactions")}</legend>
          {transactions.map((item, index) => (
            <div key={index} className="editRow">
              <input dir="auto" value={item.what} onChange={(event) => setTransactions(change(transactions, index, { what: event.target.value }))} placeholder={t("cu.txWhat")} aria-label={`${t("cu.txWhat")} ${index + 1}`} />
              <input dir="ltr" value={item.amount} onChange={(event) => setTransactions(change(transactions, index, { amount: event.target.value }))} placeholder="250 SAR" aria-label={`${t("cu.txAmount")} ${index + 1}`} />
              <button type="button" className="iconButton" onClick={() => setTransactions(transactions.filter((_, at) => at !== index))} aria-label={`${t("ui.remove")} ${item.what}`}><Trash2 size={18} /></button>
            </div>
          ))}
          {transactions.length < 5 && <button type="button" className="button" onClick={() => setTransactions([...transactions, { what: "", amount: "" }])}><Plus size={16} /> {t("cu.txAdd")}</button>}
        </fieldset>
        <fieldset className="wide">
          <legend>{t("cu.offers")}</legend>
          {offers.map((offer, index) => (
            <div key={index} className="editRow offer">
              <input dir="auto" value={offer.title} onChange={(event) => setOffers(change(offers, index, { title: event.target.value }))} placeholder={t("cu.offerTitle")} aria-label={`${t("cu.offerTitle")} ${index + 1}`} required />
              <input dir="auto" value={offer.terms} onChange={(event) => setOffers(change(offers, index, { terms: event.target.value }))} placeholder={t("cu.offerTerms")} aria-label={`${t("cu.offerTerms")} ${index + 1}`} required />
              <button type="button" className="iconButton" onClick={() => setOffers(offers.filter((_, at) => at !== index))} aria-label={`${t("ui.remove")} ${offer.title}`}><Trash2 size={18} /></button>
            </div>
          ))}
          {offers.length < 6 && <button type="button" className="button" onClick={() => setOffers([...offers, { id: "", title: "", terms: "" }])}><Plus size={16} /> {t("cu.offerAdd")}</button>}
        </fieldset>
      </Form>
    </Sheet>
  );
}
