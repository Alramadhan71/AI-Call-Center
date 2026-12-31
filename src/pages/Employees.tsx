import { Plus } from "lucide-react";
import { useState } from "react";
import { api, useApi } from "../api";
import { useI18n } from "../i18n";
import type { Employee, User } from "../types";
import { Avatar, Badge, Confirm, CopyButton, Empty, Field, Form, Loaded, PageHead, SearchBox, Select, Sheet, Tone, useToast } from "../ui";

const departments = ["support", "billing", "sales", "retention", "management"];
const tones: Record<Employee["status"], Tone> = { available: "green", busy: "amber", offline: "neutral" };

export function EmployeesPage({ user }: { user: User }) {
  const { t, code } = useI18n();
  const from = useApi<{ employees: Employee[] }>("/api/employees", 30);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [editing, setEditing] = useState<Employee | "new" | null>(null);
  const [password, setPassword] = useState<{ name: string; value: string } | null>(null);
  return (
    <>
      <PageHead title={t("nav.employees")} lead={t("em.lead")}><button className="button primary" onClick={() => setEditing("new")}><Plus size={18} /> {t("em.add")}</button></PageHead>
      <div className="filters">
        <SearchBox value={search} onChange={setSearch} placeholder={t("em.search")} />
        <Select bare label={t("em.department")} value={department} onChange={setDepartment} options={[["", `${t("em.department")}: ${t("ui.all")}`], ...departments.map((item): [string, string] => [item, code("dept", item)])]} />
      </div>
      <Loaded from={from}>
        {({ employees }) => {
          const visible = employees.filter((item) => (!department || item.department === department) && `${item.name} ${item.login}`.toLowerCase().includes(search.trim().toLowerCase()))
            .sort((a, b) => Number(b.active) - Number(a.active));
          const active = employees.filter((item) => item.active);
          const sum = (key: "openCases" | "openTickets" | "resolved") => active.reduce((total, item) => total + item[key], 0);
          const numbers = [[t("em.availableNow"), active.filter((item) => item.status === "available" && !item.pending).length], [t("pf.openCases"), sum("openCases")], [t("pf.openTickets"), sum("openTickets")], [t("em.resolved"), sum("resolved")]];
          if (!visible.length) return <section className="panel"><Empty title={t("em.noMatch")} /></section>;
          return (
            <>
            <section className="stats">{numbers.map(([label, value]) => <div key={label}><span>{label}</span><strong><bdi>{value}</bdi></strong></div>)}</section>
            <div className="tableWrap">
              <table className="records">
                <thead><tr><th>{t("em.name")}</th><th>{t("em.department")}</th><th>{t("em.status")}</th><th>{t("em.load")}</th><th>{t("em.resolved")}</th></tr></thead>
                <tbody>{visible.map((item) => (
                  <tr key={item.id} onClick={() => setEditing(item)} className={item.active ? "" : "off"}>
                    <td className="lead"><div className="person"><Avatar name={item.name} /><div><button className="textButton" dir="auto">{item.name}</button><small><bdi>{item.login}</bdi>{item.role === "admin" && ` · ${t("em.admin")}`}</small></div></div></td>
                    <td data-label={t("em.department")}>{code("dept", item.department)}</td>
                    <td data-label={t("em.status")}>{!item.active ? <Badge>{t("em.inactive")}</Badge> : item.pending ? <Badge tone="blue">{t("em.pending")}</Badge> : <Badge tone={tones[item.status]}>{code("availability", item.status)}</Badge>}</td>
                    <td data-label={t("em.load")}><Load cases={item.openCases} tickets={item.openTickets} /></td><td data-label={t("em.resolved")}>{item.resolved}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            </>
          );
        }}
      </Loaded>
      {editing && <EmployeeSheet key={editing === "new" ? "new" : editing.id} employee={editing === "new" ? null : editing} self={editing !== "new" && editing.id === user.id} onClose={() => setEditing(null)} onSaved={from.reload} onPassword={(name, value) => setPassword({ name, value })} />}
      {password && (
        <Sheet small title={t("em.password", { name: password.name })} onClose={() => setPassword(null)}>
          <p className="muted">{t("em.passwordText")}</p><code className="secret" dir="ltr">{password.value}</code>
          <div className="formActions"><CopyButton text={password.value} /><button className="button primary" onClick={() => setPassword(null)}>{t("ui.close")}</button></div>
        </Sheet>
      )}
    </>
  );
}

function Load({ cases, tickets }: { cases: number; tickets: number }) {
  const { t } = useI18n();
  if (!cases && !tickets) return <span className="muted">{t("em.free")}</span>;
  return <div className="load"><span aria-hidden="true">{Array.from({ length: Math.min(12, cases + tickets) }, (_, index) => <i key={index} className={index < cases ? "case" : ""} />)}</span><small>{t("em.loadOf", { cases, tickets })}</small></div>;
}

function EmployeeSheet({ employee, self, onClose, onSaved, onPassword }: { employee: Employee | null; self: boolean; onClose: () => void; onSaved: () => Promise<void>; onPassword: (name: string, value: string) => void }) {
  const { t, code } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({ name: employee?.name ?? "", login: employee?.login ?? "", role: employee?.role ?? "employee", department: employee?.department ?? "support", languages: employee?.languages ?? "both" });
  const [asking, setAsking] = useState<"deactivate" | "reset" | null>(null);
  const set = (key: keyof typeof form) => (value: string) => setForm((old) => ({ ...old, [key]: value }));
  const url = `/api/employees/${employee?.id}`;

  async function save() {
    if (employee) await api(url, "PATCH", form);
    else onPassword(form.name, (await api<{ password: string }>("/api/employees", "POST", form)).password);
    await onSaved();
    onClose();
    if (employee) toast(t("em.saved", { name: form.name }));
  }
  async function setActive(active: boolean) {
    await api(url, "PATCH", { active });
    await onSaved();
    onClose();
    toast(t(active ? "em.activated" : "em.deactivated", { name: employee!.name }));
  }
  async function reset() {
    const { password } = await api<{ password: string }>(`${url}/password`, "POST");
    await onSaved();
    onClose();
    onPassword(employee!.name, password);
  }

  if (employee && asking) {
    return asking === "reset"
      ? <Confirm key="reset" title={t("em.resetAsk", { name: employee.name })} text={t("em.resetText")} action={t("em.reset")} onConfirm={reset} onClose={() => setAsking(null)} />
      : <Confirm key="off" title={t("em.deactivateAsk", { name: employee.name })} text={t("em.deactivateText")} action={t("em.deactivate")} onConfirm={() => setActive(false)} onClose={() => setAsking(null)} />;
  }
  return (
    <Sheet key="form" title={employee ? t("em.edit") : t("em.add")} onClose={onClose}>
      <Form onSubmit={save} onCancel={onClose}>
        <Field label={t("em.name")}><input dir="auto" value={form.name} onChange={(event) => set("name")(event.target.value)} minLength={2} maxLength={80} required /></Field>
        <Field label={t("em.email")}><input dir="ltr" type={employee && !employee.login.includes("@") ? "text" : "email"} value={form.login} onChange={(event) => set("login")(event.target.value)} maxLength={120} autoComplete="off" required /></Field>
        <Select label={t("em.department")} value={form.department} onChange={set("department")} options={departments.map((item) => [item, code("dept", item)])} />
        <Select label={t("em.languages")} value={form.languages} onChange={set("languages")} options={["both", "ar", "en"].map((item) => [item, code("lang", item)])} />
        <Field wide label={t("em.role")} hint={t("em.roleHint")}><select value={form.role} onChange={(event) => set("role")(event.target.value)}><option value="employee">{t("em.employee")}</option><option value="admin">{t("em.admin")}</option></select></Field>
      </Form>
      {employee && !self && (
        <div className="sheetExtra">
          {employee.active ? <><button className="button" onClick={() => setAsking("reset")}>{t("em.reset")}</button><button className="button danger" onClick={() => setAsking("deactivate")}>{t("em.deactivate")}</button></> : <Reactivate onConfirm={() => setActive(true)} />}
        </div>
      )}
    </Sheet>
  );
}

function Reactivate({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const { t } = useI18n();
  return <Form onSubmit={onConfirm} submit={t("em.activate")}>{null}</Form>;
}
