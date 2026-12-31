import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { api, codesOf, useApi } from "../api";
import { useI18n } from "../i18n";
import { navigate } from "../router";
import type { Call, CallDetail, Teammate, User } from "../types";
import { Avatar, CallBadge, CopyButton, Empty, Field, Link, Loaded, PageHead, Select, useCallText, useToast } from "../ui";
import { RelatedTickets, TranscriptOf } from "./Calls";
import { TicketSheet } from "./Tickets";

export function InboxPage({ id, user, onChange }: { id: string; user: User; onChange: () => void }) {
  const { t, code, ago, lang } = useI18n();
  const { name } = useCallText();
  const queue = useApi<{ calls: Call[] }>("/api/queue", 10);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const refresh = async () => {
    await queue.reload();
    onChange();
  };
  return (
    <>
      <PageHead title={t("nav.inbox")} lead={t("inbox.lead")} />
      <Loaded from={queue}>
        {({ calls }) => calls.length === 0 && !id ? <section className="panel"><Empty title={t("inbox.empty")} text={t("inbox.emptyText")} /></section> : (
          <div className={id ? "split master chosen" : "split master"}>
            <section className="panel masterList">
              {(["in_progress", "waiting"] as const).map((status) => {
                const items = calls.filter((call) => call.status === status);
                return (
                  <div key={status} className="block">
                    <h3>{t(status === "waiting" ? "inbox.waiting" : "inbox.mine")} <span className="muted">{items.length}</span></h3>
                    {items.map((call) => (
                      <Link key={call.id} to={`/inbox/${call.id}`} current={call.id === (id || calls[0]?.id)} className="row"><Avatar name={name(call)} tone={status === "waiting" ? "amber" : ""} /><span className="rowText"><strong dir="auto">{name(call)}</strong><small>{call.transferReason && code("reason", call.transferReason)}</small></span><small>{ago(call.transferredAt!)}</small></Link>
                    ))}
                  </div>
                );
              })}
            </section>
            <div className="masterDetail">
              <Link to="/inbox" className="backLink narrowOnly"><Back size={18} /> {t("nav.inbox")}</Link><Case key={id || calls[0].id} id={id || calls[0].id} user={user} onChange={refresh} />
            </div>
          </div>
        )}
      </Loaded>
    </>
  );
}

function Case({ id, user, onChange }: { id: string; user: User; onChange: () => Promise<void> }) {
  const { t, code } = useI18n();
  const { name, summary } = useCallText();
  const toast = useToast();
  const from = useApi<CallDetail>(`/api/calls/${id}`, 20);
  const team = useApi<{ team: Teammate[] }>("/api/team");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const saved = from.data?.call.note;

  useEffect(() => {
    if (saved !== undefined) setNote((old) => old ?? saved);
  }, [saved]);

  async function act(action: "take" | "resolve" | "return" | "assign", ownerId?: string) {
    setBusy(true);
    try {
      await api(`/api/calls/${id}`, "PATCH", { action, ownerId, ...(action === "take" ? {} : { note: note ?? "" }) });
      if (action === "take") {
        toast(t("inbox.taken", { id }));
        await from.reload();
      } else {
        toast(action === "assign" ? t("inbox.assigned", { id, name: team.data?.team.find((item) => item.id === ownerId)?.name ?? "" }) : t(action === "resolve" ? "inbox.resolved" : "inbox.returned", { id }));
        navigate("/inbox");
      }
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
      await from.reload();
    } finally {
      setBusy(false);
      await onChange();
    }
  }

  return (
    <Loaded from={from}>
      {(detail) => {
        const { call, customer } = detail;
        const mine = call.status === "in_progress" && call.ownerId === user.id;
        const opening = t(call.customerId ? "inbox.openingText" : "inbox.verifyText");
        const colleagues = (team.data?.team ?? []).filter((item) => item.id !== user.id);
        return (
          <div className="caseGrid"><section className="panel stack">
            <header className="caseHead"><Avatar name={name(call)} tone={call.status === "waiting" ? "amber" : ""} /><div><h2 dir="auto">{name(call)}</h2><small><bdi>{call.id}</bdi></small></div><CallBadge status={call.status} /></header>
            <p>{summary(call)}</p>
            <dl className="facts">
              <div><dt>{t("inbox.phone")}</dt><dd>{customer?.phone ? <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`}><bdi>{customer.phone}</bdi></a> : t("inbox.noPhone")}</dd></div>
              <div><dt>{t("calls.reason")}</dt><dd>{call.transferReason ? code("reason", call.transferReason) : "—"}</dd></div>
              <div><dt>{t("calls.language")}</dt><dd>{call.language ? code("lang", call.language) : "—"}</dd></div>
              {customer && call.customerId && <div><dt>{t("cu.card")}</dt><dd>{code("cu", customer.cardStatus)}</dd></div>}
            </dl>
            {call.status === "waiting" && <button className="button primary big" disabled={busy} onClick={() => void act("take")}>{t("inbox.take")}</button>}
            {mine && (
              <>
                <div className="block opening"><h3>{t("inbox.opening")}</h3><p>{opening}</p><CopyButton text={opening} /></div>
                <Field label={t("calls.note")}><textarea dir="auto" rows={3} value={note ?? ""} onChange={(event) => setNote(event.target.value)} placeholder={t("inbox.notePlaceholder")} maxLength={2000} /></Field>
                <div className="caseActions">
                  <button className="button primary" disabled={busy} onClick={() => void act("resolve")}><Check size={18} /> {t("inbox.resolve")}</button>
                  {colleagues.length > 0 && <Select bare label={t("inbox.assign")} value="" onChange={(value) => value && void act("assign", value)} options={[["", t("inbox.assign")], ...colleagues.map((item): [string, string] => [item.id, `${item.name} · ${code("availability", item.status)}`])]} />}
                  <button className="button" disabled={busy} onClick={() => void act("return")}>{t("inbox.return")}</button>
                </div>
              </>
            )}
            <RelatedTickets detail={detail} onNew={() => setCreating(true)} />
            {creating && <TicketSheet user={user} call={call} onClose={() => setCreating(false)} onSaved={from.reload} />}
          </section>
          <section className="panel"><h2>{t("calls.transcript")}</h2><TranscriptOf detail={detail} /></section></div>
        );
      }}
    </Loaded>
  );
}
