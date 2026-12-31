import { ArrowLeft, ArrowRight, Download, Plus } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { api, codesOf, useApi } from "../api";
import { clock, useI18n } from "../i18n";
import { navigate } from "../router";
import type { Call, CallDetail, User } from "../types";
import { Avatar, CallBadge, Empty, Link, Loaded, PageHead, Pager, SearchBox, Select, Transcript, useCallText, useToast } from "../ui";
import { TicketSheet } from "./Tickets";

const statuses = ["waiting", "in_progress", "resolved", "ai_resolved", "incomplete", "failed"];

function periodStart(days: string) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - Number(days) + 1);
  return start.toISOString();
}

// Spreadsheet apps run cells that start with these characters as formulas.
const csvCell = (value: unknown) => `"${String(value ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

export function CallsPage({ id, query, user }: { id: string; query: URLSearchParams; user: User }) {
  return id ? <CallRecord id={id} user={user} /> : <CallList query={query} />;
}

function CallList({ query }: { query: URLSearchParams }) {
  const { t, code, when } = useI18n();
  const { name, topics } = useCallText();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const status = query.get("status") ?? "";
  const language = query.get("language") ?? "";
  const days = query.get("days") ?? "";
  const params = new URLSearchParams({ q: useDeferredValue(search), status, language, from: days ? periodStart(days) : "" });
  const filters = params.toString();
  const from = useApi<{ calls: Call[]; total: number; pageSize: number }>(`/api/calls?${filters}&page=${page}`, 30);
  const filtered = Boolean(search || status || language || days);

  useEffect(() => setPage(0), [filters]);

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    navigate(`/calls${next.size ? `?${next}` : ""}`, true);
  }

  async function exportCsv() {
    try {
      const { calls } = await api<{ calls: Call[] }>(`/api/calls?${filters}&all=1`);
      const head = [t("calls.id"), t("calls.started"), t("calls.customer"), t("calls.topics"), t("calls.language"), t("calls.duration"), t("calls.status"), t("calls.owner")];
      const rows = calls.map((call) => [call.id, call.startedAt, name(call), topics(call), call.language ? code("lang", call.language) : "", clock(call.durationSec), code("call", call.status), call.ownerName]);
      const url = URL.createObjectURL(new Blob([`\uFEFF${[head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}`], { type: "text/csv" }));
      Object.assign(document.createElement("a"), { href: url, download: `calls-${new Date().toISOString().slice(0, 10)}.csv` }).click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
    }
  }

  return (
    <>
      <PageHead title={t("nav.calls")} lead={t("calls.lead")}><button className="button" onClick={() => void exportCsv()} disabled={!from.data?.total}><Download size={18} /> {t("calls.export")}</button></PageHead>
      <div className="filters">
        <SearchBox value={search} onChange={setSearch} placeholder={t("calls.search")} />
        <Select bare label={t("calls.status")} value={status} onChange={(value) => setFilter("status", value)} options={[["", t("calls.status")], ...statuses.map((item): [string, string] => [item, code("call", item)])]} />
        <Select bare label={t("calls.language")} value={language} onChange={(value) => setFilter("language", value)} options={[["", t("calls.language")], ...["ar", "en", "mixed"].map((item): [string, string] => [item, code("lang", item)])]} />
        <Select bare label={t("calls.from")} value={days} onChange={(value) => setFilter("days", value)} options={[["", t("calls.anytime")], ["1", t("ov.today")], ["7", t("ov.7")], ["30", t("ov.30")]]} />
      </div>
      <Loaded from={from}>
        {({ calls, total, pageSize }) => total === 0 ? (
          <section className="panel">{filtered
            ? <Empty title={t("calls.noMatch")}><button className="button" onClick={() => { setSearch(""); navigate("/calls", true); }}>{t("ui.clear")}</button></Empty>
            : <Empty title={t("calls.empty")} text={t("calls.emptyText")} />}</section>
        ) : (
          <>
            <div className="tableWrap">
              <table className="records">
                <thead><tr><th>{t("calls.customer")}</th><th>{t("calls.topics")}</th><th>{t("calls.status")}</th><th>{t("calls.owner")}</th><th>{t("calls.duration")}</th><th>{t("calls.started")}</th></tr></thead>
                <tbody>{calls.map((call) => (
                  <tr key={call.id} onClick={() => navigate(`/calls/${call.id}`)}>
                    <td className="lead"><div className="person"><Avatar name={name(call)} tone={call.status === "waiting" ? "amber" : ""} /><div><Link to={`/calls/${call.id}`}><span dir="auto">{name(call)}</span></Link><small><bdi>{call.id}</bdi>{call.language && ` · ${code("lang", call.language)}`}</small></div></div></td>
                    <td data-label={t("calls.topics")}>{topics(call)}</td><td data-label={t("calls.status")}><CallBadge status={call.status} /></td>
                    <td className="wideCell" data-label={t("calls.owner")}><span dir="auto">{call.ownerName ?? "—"}</span></td><td className="wideCell" data-label={t("calls.duration")}><bdi>{clock(call.durationSec)}</bdi></td><td data-label={t("calls.started")}>{when(call.startedAt)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <Pager page={page} total={total} pageSize={pageSize} onPage={setPage} />
          </>
        )}
      </Loaded>
    </>
  );
}

export function TranscriptOf({ detail }: { detail: CallDetail }) {
  const { t } = useI18n();
  if (detail.transcript.length) return <Transcript lines={detail.transcript} />;
  return <p className="muted">{t(detail.call.hasTranscript ? "calls.expired" : "calls.noTranscript")}</p>;
}

export function RelatedTickets({ detail, onNew }: { detail: CallDetail; onNew: () => void }) {
  const { t, code } = useI18n();
  return (
    <div className="block">
      <h3>{t("calls.related")}</h3>
      {detail.tickets.map((ticket) => <Link key={ticket.id} to={`/tickets/${ticket.id}`} className="lineLink"><span dir="auto">{ticket.title}</span><small>{code("tk", ticket.status)}</small></Link>)}
      <button className="button" onClick={onNew}><Plus size={18} /> {t("calls.newTicket")}</button>
    </div>
  );
}

function CallRecord({ id, user }: { id: string; user: User }) {
  const { t, code, when, lang } = useI18n();
  const { name, summary } = useCallText();
  const from = useApi<CallDetail>(`/api/calls/${id}`);
  const [creating, setCreating] = useState(false);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <>
      <Link to="/calls" className="backLink"><Back size={18} /> {t("nav.calls")}</Link>
      <Loaded from={from}>
        {(detail) => {
          const { call } = detail;
          const facts: [string, string][] = [
            [t("calls.started"), when(call.startedAt)], [t("calls.duration"), clock(call.durationSec)], [t("calls.language"), call.language ? code("lang", call.language) : "—"],
            [t("calls.owner"), call.ownerName ?? "—"], ...(call.transferReason ? [[t("calls.reason"), code("reason", call.transferReason)] as [string, string]] : []),
          ];
          return (
            <>
              <PageHead title={name(call)} lead={call.id}><CallBadge status={call.status} /></PageHead>
              <div className="split wideStart fill">
                <section className="panel"><h2>{t("calls.transcript")}</h2><TranscriptOf detail={detail} /></section>
                <section className="panel stack">
                  <div className="block"><h3>{t("calls.summary")}</h3><p>{summary(call)}</p></div>
                  <dl className="facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd dir="auto">{value}</dd></div>)}</dl>
                  {call.note && <div className="block"><h3>{t("calls.note")}</h3><p dir="auto">{call.note}</p></div>}
                  <RelatedTickets detail={detail} onNew={() => setCreating(true)} />
                </section>
              </div>
              {creating && <TicketSheet user={user} call={call} onClose={() => setCreating(false)} onSaved={from.reload} />}
            </>
          );
        }}
      </Loaded>
    </>
  );
}
