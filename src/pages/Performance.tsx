import { useState } from "react";
import { useApi } from "../api";
import { clock, useI18n } from "../i18n";
import { Link, Loaded, PageHead, Segmented } from "../ui";

type Day = { at: string; taken: number; resolved: number };
type Performance = { taken: number; resolved: number; openCases: number; avgPickupSec: number | null; ticketsClosed: number; openTickets: number; overdue: number; daily: Day[] };

export function PerformancePage() {
  const { t } = useI18n();
  const [days, setDays] = useState<"1" | "7" | "30">("7");
  const from = useApi<Performance>(`/api/performance?days=${days}&offset=${new Date().getTimezoneOffset()}`, 60);
  return (
    <>
      <PageHead title={t("nav.performance")} lead={t("pf.lead")}><Segmented label={t("calls.from")} value={days} onChange={setDays} options={[{ value: "1", label: t("pf.24h") }, { value: "7", label: t("ov.7") }, { value: "30", label: t("ov.30") }]} /></PageHead>
      <Loaded from={from}>
        {(data) => (
          <>
            <section className="stats">
              {[[t("pf.taken"), data.taken], [t("pf.resolved"), data.resolved], [t("pf.pickup"), data.avgPickupSec === null ? "—" : clock(data.avgPickupSec)], [t("pf.closed"), data.ticketsClosed]].map(([label, value]) => <div key={label}><span>{label}</span><strong><bdi>{value}</bdi></strong></div>)}
            </section>
            <div className="split wideStart fill">
              <Daily days={data.daily} />
              <section className="panel plate">
                <h2>{t("pf.now")}</h2>
                {[{ n: data.openCases, label: t("pf.openCases"), to: "/inbox" }, { n: data.openTickets, label: t("pf.openTickets"), to: "/tickets?show=mine" }, { n: data.overdue, label: t("pf.overdue"), to: "/tickets?show=overdue", urgent: data.overdue > 0 }].map((item) => (
                  <Link key={item.label} to={item.to} className="attentionRow"><b className={item.urgent ? "urgent" : ""}>{item.n}</b><span>{item.label}</span></Link>
                ))}
              </section>
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}

function Daily({ days }: { days: Day[] }) {
  const { t, day } = useI18n();
  const top = Math.max(1, ...days.flatMap((item) => [item.taken, item.resolved]));
  const every = Math.ceil(days.length / 8);
  const wide = days.length <= 7;
  return (
    <section className="panel daily">
      <div className="panelHead"><h2>{t("pf.daily")}</h2><ul className="legend"><li><i />{t("pf.taken")}</li><li><i className="done" />{t("pf.resolved")}</li></ul></div>
      <div className="chart pairs" aria-hidden="true">{days.map((item, index) => (
        <div key={item.at} className="barSlot" title={`${day(item.at)} · ${t("pf.taken")} ${item.taken} · ${t("pf.resolved")} ${item.resolved}`}>
          <div className="pair">{([["taken", item.taken], ["done", item.resolved]] as const).map(([name, value]) => <span key={name}>{wide && value > 0 && <b>{value}</b>}<i className={name} style={{ height: `calc((100% - 22px) * ${value / top})` }} /></span>)}</div>
          <span className="tick">{index % every === 0 ? day(item.at) : ""}</span>
        </div>
      ))}</div>
      <table className="srOnly"><thead><tr><th>{t("ov.period")}</th><th>{t("pf.taken")}</th><th>{t("pf.resolved")}</th></tr></thead><tbody>{days.map((item) => <tr key={item.at}><td>{day(item.at)}</td><td>{item.taken}</td><td>{item.resolved}</td></tr>)}</tbody></table>
    </section>
  );
}
