import { BarChart3, Contact, Ellipsis, Inbox, KeyRound, Languages, LayoutGrid, LogOut, Mic, PhoneCall, Search, Ticket, Users } from "lucide-react";
import { ReactNode, useDeferredValue, useEffect, useState } from "react";
import { api, codesOf, useApi } from "./api";
import { clock, useI18n } from "./i18n";
import { CallsPage } from "./pages/Calls";
import { ConsolePage } from "./pages/Console";
import { CustomersPage } from "./pages/Customers";
import { EmployeesPage } from "./pages/Employees";
import { InboxPage } from "./pages/Inbox";
import { LoginPage, PasswordForm, PasswordPage } from "./pages/Login";
import { OverviewPage } from "./pages/Overview";
import { PerformancePage } from "./pages/Performance";
import { TicketsPage } from "./pages/Tickets";
import { navigate, useRoute } from "./router";
import type { Availability, Call, Customer, Role, User } from "./types";
import { Avatar, Confirm, Errors, Link, SearchBox, Segmented, Sheet, useCallText, useToast } from "./ui";
import { useVoice, VoiceProvider } from "./voice";

type Page = "overview" | "inbox" | "calls" | "tickets" | "customers" | "employees" | "console" | "performance";

const pages: Record<Role, Page[]> = {
  admin: ["overview", "calls", "tickets", "customers", "employees", "performance", "inbox", "console"],
  employee: ["inbox", "calls", "tickets", "performance"],
};
// Administrators reach the inbox and the live call from the "Now" page.
const inside: Page[] = ["inbox", "console"];
const phoneBar: Record<Role, Page[]> = { admin: ["overview", "calls", "console", "tickets"], employee: pages.employee };
const icons = { overview: LayoutGrid, inbox: Inbox, calls: PhoneCall, tickets: Ticket, customers: Contact, employees: Users, console: Mic, performance: BarChart3 };

export function App() {
  const { t } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  async function load() {
    setStatus("loading");
    try {
      setUser((await api<{ user: User }>("/api/me")).user);
      setStatus("ready");
    } catch (error) {
      setStatus(codesOf(error).includes("signed_out") ? "ready" : "failed");
    }
  }

  useEffect(() => {
    void load();
    const signedOut = () => setUser(null);
    window.addEventListener("signed-out", signedOut);
    return () => window.removeEventListener("signed-out", signedOut);
  }, []);

  if (status === "loading") return <div className="boot" role="status"><img src="/logo.png" alt="" /><span className="srOnly">{t("ui.loading")}</span></div>;
  if (status === "failed") return <div className="boot"><Errors codes={["offline"]} /><button className="button" onClick={() => void load()}>{t("ui.retry")}</button></div>;
  if (!user) return <LoginPage onLogin={setUser} />;
  if (user.mustChangePassword) return <PasswordPage onDone={setUser} />;
  return <VoiceProvider key={user.id}><Shell user={user} onUser={setUser} /></VoiceProvider>;
}

function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <Link to="/"><img src="/logo.png" alt="" /><strong>{t("app.name")}</strong></Link>
    </div>
  );
}

function Shell({ user, onUser }: { user: User; onUser: (user: User | null) => void }) {
  const { t, code } = useI18n();
  const route = useRoute();
  const voice = useVoice();
  const counts = useApi<{ waiting: number; tickets: number }>("/api/counts", 15);
  const [sheet, setSheet] = useState<"menu" | "find" | "password" | "logout" | null>(null);
  const allowed = pages[user.role];
  const page = allowed.find((item) => item === route.page);

  useEffect(() => {
    if (!page) navigate(`/${allowed[0]}`, true);
  }, [page]);
  useEffect(() => {
    setSheet(null);
    void counts.reload();
  }, [route.page, route.id, voice.ended]);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.code !== "KeyK") return;
      event.preventDefault();
      setSheet((old) => old ?? "find");
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  async function logout() {
    await api("/api/logout", "POST");
    navigate("/", true);
    onUser(null);
  }

  const badge = (item: Page) => {
    const value = item === (user.role === "admin" ? "overview" : "inbox") ? counts.data?.waiting : item === "tickets" ? counts.data?.tickets : 0;
    return value ? <b className="count">{value}</b> : null;
  };
  const item = (name: Page, onPhone = false) => {
    const Icon = icons[name];
    return <Link key={name} to={`/${name}`} current={page === name || (name === "overview" && page !== undefined && inside.includes(page) && !(onPhone && page === "console"))} className={name === "console" ? "navItem voice" : "navItem"}><Icon size={20} aria-hidden="true" /><span>{code("nav", name)}</span>{badge(name)}</Link>;
  };
  const askLogout = () => (voice.state === "idle" ? void logout() : setSheet("logout"));
  const account = <Account user={user} onUser={onUser} onPassword={() => setSheet("password")} onLogout={askLogout} />;
  const rest = allowed.filter((name) => !phoneBar[user.role].includes(name));

  const content: Record<Page, ReactNode> = {
    overview: <OverviewPage user={user} onChange={counts.reload} />, inbox: <InboxPage id={route.id} user={user} onChange={counts.reload} />, calls: <CallsPage id={route.id} query={route.query} user={user} />,
    tickets: <TicketsPage id={route.id} query={route.query} user={user} onChange={counts.reload} />, customers: <CustomersPage id={route.id} query={route.query} />,
    employees: <EmployeesPage user={user} />, console: <ConsolePage user={user} />, performance: <PerformancePage />,
  };

  return (
    <div className="shell">
      <header className="topbar">
        <Brand />
        <nav aria-label={t("nav.main")}>{allowed.filter((name) => user.role === "employee" || !inside.includes(name)).map((name) => item(name))}</nav>
        <div className="topActions">
          <button className="iconButton round" onClick={() => setSheet("find")} aria-label={t("find.title")} title="Ctrl K"><Search size={18} /></button>
          <button className="avatarButton" onClick={() => setSheet("menu")} aria-label={t("app.account")}><Avatar name={user.name} /></button>
        </div>
      </header>
      <main>
        {user.demo && <p className="demoNote">{t("app.demo")}</p>}
        {page && content[page]}
      </main>
      {voice.state !== "idle" && page !== "console" && <Link to="/console" className="livePill"><Mic size={16} /> {t("app.callLive")} <bdi>{clock(voice.seconds)}</bdi></Link>}
      <nav className="phoneBar" aria-label={t("nav.main")}>
        {phoneBar[user.role].map((name) => item(name, true))}
        {rest.length > 0 && <button className="navItem" onClick={() => setSheet("menu")} aria-current={rest.includes(page!) ? "page" : undefined}><Ellipsis size={20} aria-hidden="true" /><span>{t("nav.more")}</span></button>}
      </nav>
      {sheet === "menu" && <Sheet kind="menu" title={t("app.account")} onClose={() => setSheet(null)}>{rest.length > 0 && <nav className="menuList narrowOnly">{rest.map((name) => item(name, true))}</nav>}{account}</Sheet>}
      {sheet === "find" && <Finder user={user} onClose={() => setSheet(null)} />}
      {sheet === "password" && <ChangePassword onClose={() => setSheet(null)} onDone={onUser} />}
      {sheet === "logout" && <Confirm title={t("app.logout")} text={t("app.logoutLive")} action={t("app.logout")} onConfirm={logout} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Finder({ user, onClose }: { user: User; onClose: () => void }) {
  const { t, when } = useI18n();
  const { name, topics } = useCallText();
  const [text, setText] = useState("");
  const search = useDeferredValue(text.trim());
  const ready = search.length > 1;
  const customers = useApi<{ customers: Customer[] }>(user.role === "admin" ? "/api/customers" : null);
  const calls = useApi<{ calls: Call[] }>(ready ? `/api/calls?q=${encodeURIComponent(search)}&page=0` : null);
  const people = ready ? (customers.data?.customers ?? []).filter((item) => `${item.name} ${item.accountNumber} ${item.phone}`.toLowerCase().includes(search.toLowerCase())).slice(0, 4) : [];
  const found = ready ? (calls.data?.calls ?? []).slice(0, 6) : [];
  return (
    <Sheet kind="find" title={t("find.title")} onClose={onClose}>
      <div className="finder" onClick={(event) => (event.target as HTMLElement).closest("a") && onClose()}>
        <SearchBox value={text} onChange={setText} placeholder={t("find.placeholder")} />
        <Errors codes={calls.errors ?? customers.errors} />
        {!ready && <p className="muted">{t("find.hint")}</p>}
        {ready && calls.data && !people.length && !found.length && <p className="muted">{t("find.none")}</p>}
        {people.length > 0 && <h3>{t("nav.customers")}</h3>}
        {people.map((item) => <Link key={item.id} to={`/customers/${item.id}`} className="row"><Avatar name={item.name} /><span className="rowText"><strong dir="auto">{item.name}</strong><small><bdi>{item.accountNumber}</bdi></small></span></Link>)}
        {found.length > 0 && <h3>{t("nav.calls")}</h3>}
        {found.map((call) => <Link key={call.id} to={`/calls/${call.id}`} className="row"><span className="rowText"><strong dir="auto">{name(call)}</strong><small><bdi>{call.id}</bdi> · {topics(call)}</small></span><small>{when(call.startedAt)}</small></Link>)}
      </div>
    </Sheet>
  );
}

function ChangePassword({ onClose, onDone }: { onClose: () => void; onDone: (user: User) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  return <Sheet small title={t("app.password")} onClose={onClose}><PasswordForm onDone={(user) => { onDone(user); onClose(); toast(t("pw.done")); }} /></Sheet>;
}

function Account({ user, onUser, onPassword, onLogout }: { user: User; onUser: (user: User) => void; onPassword: () => void; onLogout: () => void }) {
  const { t, code, lang, setLang } = useI18n();
  const toast = useToast();
  async function setAvailability(status: Availability) {
    try {
      onUser((await api<{ user: User }>("/api/me", "PATCH", { status })).user);
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
    }
  }
  return (
    <div className="account">
      <div className="who"><Avatar name={user.name} /><div><strong dir="auto">{user.name}</strong><small>{code("em", user.role)}</small></div></div>
      <Segmented label={t("availability.label")} value={user.status} onChange={(value) => void setAvailability(value)} options={(["available", "busy", "offline"] as const).map((value) => ({ value, label: code("availability", value) }))} />
      <div className="accountActions">
        <button onClick={() => setLang(lang === "ar" ? "en" : "ar")} lang={lang === "ar" ? "en" : "ar"}><Languages size={18} /> {t("app.language")}</button>
        <button onClick={onPassword}><KeyRound size={18} /> {t("app.password")}</button>
        <button onClick={onLogout}><LogOut size={18} /> {t("app.logout")}</button>
      </div>
    </div>
  );
}
