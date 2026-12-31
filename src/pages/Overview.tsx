import { ChevronDown, Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { api, codesOf, useApi } from "../api";
import { clock, useI18n } from "../i18n";
import { Orb } from "../orb";
import { navigate } from "../router";
import type { Call, Employee, Settings, User } from "../types";
import { Avatar, CallBadge, Empty, Link, Loaded, Segmented, useCallText, useToast } from "../ui";
import { useVoice } from "../voice";
import { dialects } from "./Console";

type Totals = { calls: number; aiRate: number | null; handoffs: number; avgSec: number | null };
type Bucket = { at: string; ai: number; handoff: number; other: number };
type Count = { key: string; value: number };
type Overview = {
  current: Totals; buckets: Bucket[]; topics: Count[];
  attention: { waiting: number; overdue: number; unassigned: number; offers: number };
};
type Days = "1" | "7" | "30";
const series = ["ai", "handoff", "other"] as const;
const totalOf = (bucket: Bucket) => bucket.ai + bucket.handoff + bucket.other;

export function OverviewPage({ user, onChange }: { user: User; onChange: () => void }) {
  const { t } = useI18n();
  const [days, setDays] = useState<Days>("1");
  const from = useApi<Overview>(`/api/overview?days=${days}&offset=${new Date().getTimezoneOffset()}`, 30);
  useEffect(() => {
    document.title = `${t("nav.overview")} · ${t("app.name")}`;
  }, [t]);
  return (
    <div className="nowGrid">
      <Queue onChange={onChange} />
      <Hero user={user} data={from.data} />
      <section className="panel insight">
        <div className="panelHead"><h2>{t("nav.calls")}</h2><Segmented label={t("calls.from")} value={days} onChange={setDays} options={[{ value: "1", label: t("ov.today") }, { value: "7", label: t("ov.7") }, { value: "30", label: t("ov.30") }]} /></div>
        <Loaded from={from}>
          {({ buckets, topics }) => buckets.some(totalOf) ? <><CallsChart buckets={buckets} hourly={days === "1"} /><Topics items={topics} /></> : <Empty title={t("ov.noCalls")} text={t("ov.noCallsText")} />}
        </Loaded>
      </section>
      <Recent />
      <Team />
    </div>
  );
}

function Hero({ user, data }: { user: User; data: Overview | null }) {
  const { t, code } = useI18n();
  const voice = useVoice();
  const toast = useToast();
  const settings = useApi<{ settings: Settings }>("/api/settings");
  const greeting = t(new Date().getHours() < 12 ? "ov.morning" : "ov.evening");
  const live = voice.state !== "idle";
  const dialect = settings.data?.settings.dialect;
  const numbers = data && [
    { value: data.current.calls, label: t("ov.calls"), to: "/calls" },
    { value: data.current.avgSec === null ? "—" : clock(data.current.avgSec), label: t("ov.avg"), to: "/calls" },
    { value: data.current.aiRate === null ? "—" : `${data.current.aiRate}%`, label: t("ov.aiRate"), to: "/calls?status=ai_resolved" },
    { value: data.attention.overdue, label: t("ov.overdue"), to: "/tickets?show=overdue", late: data.attention.overdue > 0 },
    ...(data.attention.offers ? [{ value: data.attention.offers, label: t("ov.offers"), to: "/customers?show=requests" }] : []),
    ...(data.attention.unassigned ? [{ value: data.attention.unassigned, label: t("ov.unassigned"), to: "/tickets?show=unassigned" }] : []),
  ];

  async function setDialect(value: string) {
    try {
      await api("/api/settings", "PATCH", { dialect: value });
      await settings.reload();
      toast(t("co.settingsSaved"));
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
    }
  }
  function open() {
    if (!live) voice.start(dialect!);
    navigate("/console");
  }
  const ready = live || (user.voiceReady && Boolean(dialect));

  return (
    <section className="panel hero">
      <header>
        <h1>{live ? t("ov.live") : t(user.voiceReady ? "ov.ready" : "ov.offline", { greeting })}</h1>
        {!user.voiceReady ? <p>{t("co.notReadyText")}</p> : data && <p>{t("ov.done", { n: data.current.calls, ai: data.buckets.reduce((sum, item) => sum + item.ai, 0) })}</p>}
      </header>
      <button className="orbButton" onClick={open} disabled={!ready} aria-label={t(live ? "ov.backToCall" : "co.start")}><Orb><Mic size={54} strokeWidth={1.6} /></Orb></button>
      <div className="heroActions">
        <button className="button primary big" onClick={open} disabled={!ready}>{live ? <>{t("ov.backToCall")} <bdi>{clock(voice.seconds)}</bdi></> : t("co.start")}</button>
        {dialect && !live && <label className="pillSelect"><select aria-label={t("co.dialect")} value={dialect} onChange={(event) => void setDialect(event.target.value)}>{dialects.map((item) => <option key={item} value={item}>{code("dialect", item)}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label>}
      </div>
      <div className="heroNumbers">{numbers?.map((item) => <Link key={item.label} to={item.to}><strong className={item.late ? "late" : ""}><bdi>{item.value}</bdi></strong><span>{item.label}</span></Link>)}</div>
    </section>
  );
}

function Queue({ onChange }: { onChange: () => void }) {
  const { t, code, ago } = useI18n();
  const { name } = useCallText();
  const toast = useToast();
  const from = useApi<{ calls: Call[] }>("/api/queue", 10);
  const [busy, setBusy] = useState(false);

  async function take(call: Call) {
    setBusy(true);
    try {
      await api(`/api/calls/${call.id}`, "PATCH", { action: "take" });
      toast(t("inbox.taken", { id: call.id }));
      navigate(`/inbox/${call.id}`);
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
      await from.reload();
    } finally {
      setBusy(false);
      onChange();
    }
  }

  return (
    <section className="panel queue">
      <Loaded from={from}>
        {({ calls }) => {
          const waiting = calls.filter((call) => call.status === "waiting");
          const mine = calls.filter((call) => call.status === "in_progress");
          return (
            <>
              <div className="panelHead"><h2>{t("inbox.waiting")}</h2>{calls.length > 0 && <Link to="/inbox">{t("ov.seeAll")}</Link>}</div>
              {waiting.length === 0 && <Empty title={t("inbox.empty")} text={t("inbox.emptyText")} />}
              {waiting.slice(0, 2).map((call, index) => (
                <article key={call.id} className="waitCard">
                  <div className="person"><Avatar name={name(call)} tone="amber" /><div><strong dir="auto">{name(call)}</strong><small>{call.transferReason && code("reason", call.transferReason)}</small></div><span className="wait">{ago(call.transferredAt!)}</span></div>
                  <div className="waitActions"><button className={index ? "button" : "button primary"} disabled={busy} onClick={() => void take(call)}>{t("inbox.take")}</button><Link to={`/inbox/${call.id}`} className="button">{t("ov.details")}</Link></div>
                </article>
              ))}
              {mine.length > 0 && <h2 className="second">{t("inbox.mine")}</h2>}
              {mine.slice(0, waiting.length > 1 ? 2 : 4).map((call) => <Link key={call.id} to={`/inbox/${call.id}`} className="row"><Avatar name={name(call)} /><span className="rowText"><strong dir="auto">{name(call)}</strong><small>{call.transferReason && code("reason", call.transferReason)}</small></span><small>{ago(call.transferredAt!)}</small></Link>)}
            </>
          );
        }}
      </Loaded>
    </section>
  );
}

function CallsChart({ buckets, hourly }: { buckets: Bucket[]; hourly: boolean }) {
  const { t, hour, day } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  // A day starts at its first call, so quiet night hours do not squeeze the rest.
  const used = buckets.flatMap((bucket, index) => (totalOf(bucket) ? [index] : []));
  const last = hourly ? Math.max(used[used.length - 1], 7) : buckets.length - 1;
  const shown = hourly ? buckets.slice(Math.min(used[0], last - 7), last + 1) : buckets;
  const top = Math.max(...shown.map(totalOf));
  const peak = shown.findIndex((bucket) => totalOf(bucket) === top);
  const names = { ai: t("call.ai_resolved"), handoff: t("ov.handoffs"), other: t("ov.other") };
  const label = (bucket: Bucket) => (hourly ? hour : day)(bucket.at);
  const every = Math.ceil(shown.length / 8);
  return (
    <>
      <div className="chart" aria-hidden="true" onMouseLeave={() => setActive(null)}>
        {shown.map((bucket, index) => (
          <div key={bucket.at} className="barSlot" onMouseEnter={() => setActive(index)} onClick={() => setActive(index)}>
            {shown.length <= 12 && totalOf(bucket) > 0 && <b>{totalOf(bucket)}</b>}
            <i className={index === peak ? "peak" : ""} style={{ height: `calc((100% - 46px) * ${totalOf(bucket) / top})` }} />
            <span className="tick">{index % every === 0 ? label(bucket) : ""}</span>
            {active === index && <div className={`tip ${index >= shown.length / 2 ? "before" : ""}`}><strong>{label(bucket)}</strong>{series.map((name) => <span key={name}>{names[name]} <b>{bucket[name]}</b></span>)}</div>}
          </div>
        ))}
      </div>
      <table className="srOnly"><caption>{t(hourly ? "ov.byHour" : "ov.byDay")}</caption><thead><tr><th>{t("ov.period")}</th>{series.map((name) => <th key={name}>{names[name]}</th>)}</tr></thead>
        <tbody>{shown.filter(totalOf).map((bucket) => <tr key={bucket.at}><td>{label(bucket)}</td>{series.map((name) => <td key={name}>{bucket[name]}</td>)}</tr>)}</tbody></table>
    </>
  );
}

const shades = ["var(--brand)", "var(--brand-text)", "var(--brand-deep)", "var(--grey)", "var(--text)"];

function Topics({ items }: { items: Count[] }) {
  const { t, code } = useI18n();
  if (!items.length) return null;
  const total = items.reduce((sum, item) => sum + item.value, 0);
  let at = 0;
  const slices = items.map((item, index) => `${shades[index % shades.length]} ${(at / total) * 100}% ${((at += item.value) / total) * 100}%`);
  return (
    <div className="topics">
      <h2>{t("ov.topics")}</h2>
      <div className="donut" style={{ background: `conic-gradient(${slices.join(",")})` }} aria-hidden="true" />
      <ul>{items.map((item, index) => <li key={item.key}><i style={{ background: shades[index % shades.length] }} /><span>{code("topic", item.key)}</span><b>{item.value}</b></li>)}</ul>
    </div>
  );
}

function Recent() {
  const { t, when } = useI18n();
  const { name, topics } = useCallText();
  const from = useApi<{ calls: Call[] }>("/api/calls?page=0", 30);
  return (
    <section className="panel recent">
      <div className="panelHead"><h2>{t("ov.recent")}</h2><Link to="/calls">{t("ov.seeAll")}</Link></div>
      <Loaded from={from}>
        {({ calls }) => calls.length === 0 ? <Empty title={t("calls.empty")} text={t("calls.emptyText")} /> : (
          <div className="recentRows">{calls.slice(0, 6).map((call) => (
            <Link key={call.id} to={`/calls/${call.id}`} className="recentRow"><Avatar name={name(call)} /><strong dir="auto">{name(call)}</strong><span className="topic">{topics(call)}</span><bdi>{clock(call.durationSec)}</bdi><CallBadge status={call.status} /><small>{when(call.startedAt)}</small></Link>
          ))}</div>
        )}
      </Loaded>
    </section>
  );
}

function Team() {
  const { t, code } = useI18n();
  const from = useApi<{ employees: Employee[] }>("/api/employees", 30);
  const order = { available: 0, busy: 1, offline: 2 };
  return (
    <section className="panel team">
      <div className="panelHead"><h2>{t("ov.team")}</h2><Link to="/employees">{t("ov.seeAll")}</Link></div>
      <Loaded from={from}>
        {({ employees }) => <div>{employees.filter((item) => item.active).sort((a, b) => order[a.status] - order[b.status]).slice(0, 4).map((item) => (
          <div key={item.id} className="row still"><Avatar name={item.name} /><span className="rowText"><strong dir="auto">{item.name}</strong><small>{code("dept", item.department)}</small></span><small>{item.openCases + item.openTickets ? t("em.loadOf", { cases: item.openCases, tickets: item.openTickets }) : t("em.free")}</small><span className={`presence ${item.status}`}>{code("availability", item.status)}</span></div>
        ))}</div>}
      </Loaded>
    </section>
  );
}
