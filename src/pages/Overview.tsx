import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useApi } from "../api";
import { clock, useI18n } from "../i18n";
import { Empty, Link, Loaded, PageHead, Segmented } from "../ui";

type Totals = { calls: number; aiRate: number | null; handoffs: number; avgSec: number | null };
type Bucket = { at: string; ai: number; handoff: number; other: number };
type Count = { key: string; value: number };
type Overview = {
  current: Totals; previous: Totals; buckets: Bucket[]; reasons: Count[]; topics: Count[];
  attention: { waiting: number; oldestWaiting: string | null; overdue: number; unassigned: number; offers: number };
};
const series = ["ai", "handoff", "other"] as const;

export function OverviewPage() {
  const { t, ago, lang } = useI18n();
  const [days, setDays] = useState<"1" | "7" | "30">("1");
  const from = useApi<Overview>(`/api/overview?days=${days}&offset=${new Date().getTimezoneOffset()}`, 30);
  const Arrow = lang === "ar" ? ChevronLeft : ChevronRight;

  return (
    <>
      <PageHead title={t("nav.overview")} lead={t("ov.lead")}>
        <Segmented label={t("calls.from")} value={days} onChange={setDays} options={[{ value: "1", label: t("ov.today") }, { value: "7", label: t("ov.7") }, { value: "30", label: t("ov.30") }]} />
      </PageHead>
      <Loaded from={from}>
        {({ current, previous, buckets, reasons, topics, attention }) => {
          const actions = [
            { n: attention.waiting, label: t("ov.waiting"), note: attention.oldestWaiting && t("ov.oldest", { ago: ago(attention.oldestWaiting) }), to: "/inbox", urgent: true },
            { n: attention.overdue, label: t("ov.overdue"), to: "/tickets?show=overdue", urgent: true },
            { n: attention.offers, label: t("ov.offers"), to: "/customers?show=requests" },
            { n: attention.unassigned, label: t("ov.unassigned"), to: "/tickets?show=unassigned" },
          ].filter((item) => item.n > 0);
          const shown = (value: string | number | null, suffix = "") => (value === null ? "—" : `${value}${suffix}`);
          const before = (value: string) => t(days === "1" ? "ov.prev1" : "ov.prev", { v: value });
          const stats = [
            { label: t("ov.calls"), value: shown(current.calls), before: before(shown(previous.calls)), to: `/calls?days=${days}` },
            { label: t("ov.aiRate"), value: shown(current.aiRate, "%"), before: before(shown(previous.aiRate, "%")), to: `/calls?days=${days}&status=ai_resolved` },
            { label: t("ov.handoffs"), value: shown(current.handoffs), before: before(shown(previous.handoffs)), to: "/inbox" },
            { label: t("ov.avg"), value: current.avgSec === null ? "—" : clock(current.avgSec), before: before(previous.avgSec === null ? "—" : clock(previous.avgSec)), to: `/calls?days=${days}` },
          ];
          return (
            <>
              <section className="panel attention">
                <h2>{t("ov.attention")}</h2>
                {actions.length === 0 && <p className="muted">{t("ov.clear")}</p>}
                {actions.map((item) => (
                  <Link key={item.to} to={item.to} className="attentionRow"><b className={item.urgent ? "urgent" : ""}>{item.n}</b><span>{item.label}{item.note && <small>{item.note}</small>}</span><Arrow size={18} aria-hidden="true" /></Link>
                ))}
              </section>
              <section className="stats">
                {stats.map((item) => <Link key={item.label} to={item.to}><span>{item.label}</span><strong><bdi>{item.value}</bdi></strong><small>{item.before}</small></Link>)}
              </section>
              {current.calls === 0 ? (
                <section className="panel"><Empty title={t("ov.noCalls")} text={t("ov.noCallsText")}><Link to="/console" className="button primary">{t("ov.openConsole")}</Link></Empty></section>
              ) : (
                <>
                  <CallsChart buckets={buckets} hourly={days === "1"} />
                  <div className="columns">
                    <Ranking title={t("ov.reasons")} group="reason" items={reasons} />
                    <Ranking title={t("ov.topics")} group="topic" items={topics} />
                  </div>
                </>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

function CallsChart({ buckets, hourly }: { buckets: Bucket[]; hourly: boolean }) {
  const { t, hour, day } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  const totalOf = (bucket: Bucket) => bucket.ai + bucket.handoff + bucket.other;
  const highest = Math.max(...buckets.map(totalOf));
  const top = highest <= 4 ? 4 : Math.ceil(highest / 4) * 4;
  const names = { ai: t("ov.aiRate"), handoff: t("ov.handoffs"), other: t("ov.other") };
  const label = (bucket: Bucket) => (hourly ? hour : day)(bucket.at);
  const every = hourly ? 6 : buckets.length > 10 ? 5 : 1;
  return (
    <section className="panel">
      <div className="panelHead">
        <h2>{t(hourly ? "ov.byHour" : "ov.byDay")}</h2>
        <ul className="legend">{series.map((name) => <li key={name}><i className={name} />{names[name]}</li>)}</ul>
      </div>
      <div className="chart" dir="ltr" aria-hidden="true" onMouseLeave={() => setActive(null)}>
        {[1, 0.75, 0.5, 0.25, 0].map((part) => <span key={part} className="gridLine" style={{ bottom: `${part * 100}%` }}><em>{top * part}</em></span>)}
        {buckets.map((bucket, index) => (
          <div key={bucket.at} className="barSlot" onMouseEnter={() => setActive(index)} onClick={() => setActive(index)}>
            <div className="bar" style={{ height: `${(totalOf(bucket) / top) * 100}%` }}>{series.map((name) => bucket[name] > 0 && <i key={name} className={name} style={{ flexGrow: bucket[name] }} />)}</div>
            {index % every === 0 && <span className="tick">{label(bucket)}</span>}
            {active === index && (
              <div className={`tip ${index > buckets.length / 2 ? "before" : ""}`} dir="auto"><strong>{label(bucket)}</strong>{series.map((name) => <span key={name}><i className={name} />{names[name]} <b>{bucket[name]}</b></span>)}</div>
            )}
          </div>
        ))}
      </div>
      <details className="chartTable">
        <summary>{t("ov.table")}</summary>
        <table><thead><tr><th>{t("ov.period")}</th>{series.map((name) => <th key={name}>{names[name]}</th>)}</tr></thead>
          <tbody>{buckets.filter(totalOf).map((bucket) => <tr key={bucket.at}><td>{label(bucket)}</td>{series.map((name) => <td key={name}>{bucket[name]}</td>)}</tr>)}</tbody></table>
      </details>
    </section>
  );
}

function Ranking({ title, group, items }: { title: string; group: string; items: Count[] }) {
  const { t, code } = useI18n();
  const top = items[0]?.value ?? 1;
  return (
    <section className="panel">
      <h2>{title}</h2>
      {items.length === 0 && <p className="muted">{t("ui.none")}</p>}
      <ul className="ranking">{items.map((item) => <li key={item.key}><span>{code(group, item.key)}</span><b>{item.value}</b><i style={{ width: `${(item.value / top) * 100}%` }} /></li>)}</ul>
    </section>
  );
}
