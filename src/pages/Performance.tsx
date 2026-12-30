import { useState } from "react";
import { useApi } from "../api";
import { clock, useI18n } from "../i18n";
import { Link, Loaded, PageHead, Segmented } from "../ui";

type Performance = { taken: number; resolved: number; openCases: number; avgPickupSec: number | null; ticketsClosed: number; openTickets: number; overdue: number };

export function PerformancePage() {
  const { t } = useI18n();
  const [days, setDays] = useState<"1" | "7" | "30">("7");
  const from = useApi<Performance>(`/api/performance?days=${days}`, 60);
  return (
    <>
      <PageHead title={t("nav.performance")} lead={t("pf.lead")}><Segmented label={t("calls.from")} value={days} onChange={setDays} options={[{ value: "1", label: t("pf.24h") }, { value: "7", label: t("ov.7") }, { value: "30", label: t("ov.30") }]} /></PageHead>
      <Loaded from={from}>
        {(data) => (
          <>
            <section className="stats">
              {[[t("pf.taken"), data.taken], [t("pf.resolved"), data.resolved], [t("pf.pickup"), data.avgPickupSec === null ? "—" : clock(data.avgPickupSec)], [t("pf.closed"), data.ticketsClosed]].map(([label, value]) => <div key={label}><span>{label}</span><strong><bdi>{value}</bdi></strong></div>)}
            </section>
            <section className="panel attention">
              <h2>{t("pf.now")}</h2>
              {[{ n: data.openCases, label: t("pf.openCases"), to: "/inbox" }, { n: data.openTickets, label: t("pf.openTickets"), to: "/tickets?show=mine" }, { n: data.overdue, label: t("pf.overdue"), to: "/tickets?show=overdue", urgent: data.overdue > 0 }].map((item) => (
                <Link key={item.label} to={item.to} className="attentionRow"><b className={item.urgent ? "urgent" : ""}>{item.n}</b><span>{item.label}</span></Link>
              ))}
            </section>
          </>
        )}
      </Loaded>
    </>
  );
}
