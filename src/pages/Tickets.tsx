import { Clock, Plus } from "lucide-react";
import { useState } from "react";
import { api, codesOf, useApi } from "../api";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import type { Call, Priority, Teammate, Ticket, TicketStatus, User } from "../types";
import { Empty, Field, Form, Link, Loaded, PageHead, PriorityBadge, SearchBox, Segmented, Select, Sheet, useToast } from "../ui";

const statuses: TicketStatus[] = ["open", "in_progress", "closed"];
const priorities: Priority[] = ["high", "medium", "low"];
const overdue = (ticket: Ticket) => ticket.status !== "closed" && ticket.dueAt !== null && Date.parse(ticket.dueAt) < Date.now();
type Show = "all" | "mine" | "overdue" | "unassigned";

export function TicketsPage({ id, query, user, onChange }: { id: string; query: URLSearchParams; user: User; onChange: () => void }) {
  const { t, code } = useI18n();
  const toast = useToast();
  const from = useApi<{ tickets: Ticket[] }>("/api/tickets", 30);
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [column, setColumn] = useState<TicketStatus>("open");
  const [search, setSearch] = useState("");
  const show = (query.get("show") ?? "all") as Show;
  const refresh = async () => {
    await from.reload();
    onChange();
  };
  const close = () => navigate("/tickets");

  async function move(ticket: Ticket, status: TicketStatus) {
    const before = ticket.status;
    try {
      await api(`/api/tickets/${ticket.id}`, "PATCH", { status });
      toast(t("tk.moved", { id: ticket.id, status: code("tk", status) }), { undo: () => void move({ ...ticket, status }, before) });
      await refresh();
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
    }
  }

  return (
    <>
      <PageHead title={t("nav.tickets")} lead={t("tk.lead")}><button className="button primary" onClick={() => navigate("/tickets/new")}><Plus size={18} /> {t("tk.new")}</button></PageHead>
      <div className="filters">
        <SearchBox value={search} onChange={setSearch} placeholder={t("tk.search")} />
        <Select bare label={t("tk.ticket")} value={show} onChange={(value) => navigate(value === "all" ? "/tickets" : `/tickets?show=${value}`, true)} options={[["all", t("ui.all")], ["mine", t("tk.mine")], ["overdue", t("ov.overdue")], ["unassigned", t("ov.unassigned")]]} />
        <div className="wideOnly"><Segmented label={t("tk.board")} value={layout} onChange={setLayout} options={[{ value: "board", label: t("tk.board") }, { value: "list", label: t("tk.list") }]} /></div>
      </div>
      <Loaded from={from}>
        {({ tickets }) => {
          const visible = tickets.filter((ticket) => `${ticket.id} ${ticket.title} ${ticket.customerName ?? ""} ${ticket.ownerName ?? ""}`.toLowerCase().includes(search.trim().toLowerCase())
            && (show === "all" || (show === "mine" && ticket.ownerId === user.id) || (show === "overdue" && overdue(ticket)) || (show === "unassigned" && !ticket.ownerId && ticket.status !== "closed")));
          const of = (status: TicketStatus) => visible.filter((ticket) => ticket.status === status);
          const selected = tickets.find((ticket) => ticket.id === id);
          return (
            <>
              {tickets.length === 0 ? <section className="panel"><Empty title={t("tk.empty")} text={t("tk.emptyText")} /></section>
                : visible.length === 0 ? <section className="panel"><Empty title={t("tk.noMatch")}><button className="button" onClick={() => { setSearch(""); close(); }}>{t("ui.clear")}</button></Empty></section>
                : layout === "list" ? <TicketTable tickets={visible} />
                : (
                  <>
                    <div className="narrowOnly"><Segmented label={t("tk.status")} value={column} onChange={setColumn} options={statuses.map((status) => ({ value: status, label: `${code("tk", status)} ${of(status).length}` }))} /></div>
                    <div className="board">
                      {statuses.map((status) => (
                        <section key={status} className={status === column ? "column shown" : "column"}>
                          <h2>{code("tk", status)} <span>{of(status).length}</span></h2>
                          {of(status).length === 0 && <p className="muted">{t("tk.columnEmpty")}</p>}
                          {of(status).map((ticket) => <TicketCard key={ticket.id} ticket={ticket} onMove={(next) => void move(ticket, next)} />)}
                        </section>
                      ))}
                    </div>
                  </>
                )}
              {selected && <TicketSheet key={selected.id} user={user} ticket={selected} onClose={close} onSaved={refresh} />}
            </>
          );
        }}
      </Loaded>
      {id === "new" && <TicketSheet user={user} onClose={close} onSaved={refresh} />}
    </>
  );
}

function Due({ ticket }: { ticket: Ticket }) {
  const { t, when } = useI18n();
  if (!ticket.dueAt) return <span className="muted">{t("tk.noDue")}</span>;
  return <span className={overdue(ticket) ? "due late" : "due"}><Clock size={14} aria-hidden="true" /> {overdue(ticket) && `${t("tk.overdue")} · `}{when(ticket.dueAt)}</span>;
}

function TicketCard({ ticket, onMove }: { ticket: Ticket; onMove: (status: TicketStatus) => void }) {
  const { t, code } = useI18n();
  return (
    <article className="ticket">
      <div className="ticketTop"><bdi>{ticket.id}</bdi><PriorityBadge priority={ticket.priority} /></div>
      <h3><Link to={`/tickets/${ticket.id}`}><span dir="auto">{ticket.title}</span></Link></h3>
      {ticket.customerName && <p className="muted" dir="auto">{ticket.customerName}</p>}
      <Due ticket={ticket} />
      <div className="ticketFoot"><span dir="auto">{ticket.ownerName ?? t("tk.noOwner")}</span><Select bare label={`${t("tk.status")} ${ticket.id}`} value={ticket.status} onChange={(value) => onMove(value as TicketStatus)} options={statuses.map((status) => [status, code("tk", status)])} /></div>
    </article>
  );
}

function TicketTable({ tickets }: { tickets: Ticket[] }) {
  const { t, code } = useI18n();
  return (
    <div className="tableWrap">
      <table className="records">
        <thead><tr><th>{t("tk.ticket")}</th><th>{t("tk.priority")}</th><th>{t("tk.status")}</th><th>{t("tk.owner")}</th><th>{t("tk.due")}</th></tr></thead>
        <tbody>{tickets.map((ticket) => (
          <tr key={ticket.id} onClick={() => navigate(`/tickets/${ticket.id}`)}>
            <td className="lead"><Link to={`/tickets/${ticket.id}`}><span dir="auto">{ticket.title}</span></Link><small><bdi>{ticket.id}</bdi></small></td>
            <td data-label={t("tk.priority")}><PriorityBadge priority={ticket.priority} /></td><td data-label={t("tk.status")}>{code("tk", ticket.status)}</td>
            <td data-label={t("tk.owner")}><span dir="auto">{ticket.ownerName ?? t("tk.noOwner")}</span></td><td data-label={t("tk.due")}><Due ticket={ticket} /></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function localInput(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function TicketSheet({ user, ticket, call, onClose, onSaved }: { user: User; ticket?: Ticket; call?: Call; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const { t, code, when } = useI18n();
  const toast = useToast();
  const team = useApi<{ team: Teammate[] }>("/api/team");
  const [form, setForm] = useState({
    title: ticket?.title ?? "", description: ticket?.description ?? "", priority: ticket?.priority ?? "medium", status: ticket?.status ?? "open",
    ownerId: ticket ? ticket.ownerId ?? "" : user.id, dueAt: localInput(ticket?.dueAt ?? null), note: "",
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((old) => ({ ...old, [key]: value }));
  const owners: [string, string][] = [["", t("tk.noOwner")], ...(team.data?.team ?? []).map((item): [string, string] => [item.id, `${item.name} · ${code("dept", item.department)}`])];
  if (form.ownerId && !owners.some(([id]) => id === form.ownerId)) owners.push([form.ownerId, ticket?.ownerName ?? user.name]);
  const callId = ticket?.callId ?? call?.id;

  async function save() {
    const body = { ...form, ownerId: form.ownerId || null, dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null, ...(call ? { callId: call.id } : {}) };
    const saved = await api<{ ticket: Ticket }>(ticket ? `/api/tickets/${ticket.id}` : "/api/tickets", ticket ? "PATCH" : "POST", body);
    await onSaved();
    onClose();
    toast(t(ticket ? "tk.saved" : "tk.created", { id: saved.ticket.id }));
  }

  return (
    <Sheet title={ticket ? `${t("tk.ticket")} ${ticket.id}` : t("tk.new")} onClose={onClose}>
      {callId && <p className="muted">{ticket ? <Link to={`/calls/${callId}`}>{t("tk.fromCall", { id: callId })}</Link> : t("tk.fromCall", { id: callId })}{ticket?.customerName && <> · <span dir="auto">{ticket.customerName}</span></>}</p>}
      <Form onSubmit={save} onCancel={onClose} submit={ticket ? undefined : t("calls.newTicket")}>
        <Field wide label={t("tk.title")}><input dir="auto" value={form.title} onChange={(event) => set("title")(event.target.value)} placeholder={t("tk.titlePlaceholder")} minLength={3} maxLength={120} required /></Field>
        <Field wide label={t("tk.description")}><textarea dir="auto" rows={3} value={form.description} onChange={(event) => set("description")(event.target.value)} maxLength={2000} /></Field>
        <Select label={t("tk.owner")} value={form.ownerId} onChange={set("ownerId")} options={owners} />
        <Field label={t("tk.due")}><input type="datetime-local" value={form.dueAt} onChange={(event) => set("dueAt")(event.target.value)} /></Field>
        <Select label={t("tk.priority")} value={form.priority} onChange={set("priority")} options={priorities.map((item) => [item, code("tk", item)])} />
        {ticket && <Select label={t("tk.status")} value={form.status} onChange={set("status")} options={statuses.map((item) => [item, code("tk", item)])} />}
        {ticket && ticket.notes.length > 0 && <div className="block wide"><h3>{t("tk.notes")}</h3><ul className="notes">{ticket.notes.map((note) => <li key={note.at}><small><span dir="auto">{note.byName}</span> · {when(note.at)}</small><p dir="auto">{note.text}</p></li>)}</ul></div>}
        {ticket && <Field wide label={t("tk.addNote")}><textarea dir="auto" rows={2} value={form.note} onChange={(event) => set("note")(event.target.value)} maxLength={2000} /></Field>}
      </Form>
    </Sheet>
  );
}
