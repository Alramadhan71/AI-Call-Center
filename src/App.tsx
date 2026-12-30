import { BarChart3, Contact, Ellipsis, Home, Inbox, KeyRound, Languages, LogOut, Mic, Moon, PhoneCall, Sun, Ticket, Users } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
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
import type { Availability, Role, User } from "./types";
import { Avatar, Confirm, Errors, Link, Segmented, Sheet, useToast } from "./ui";
import { useVoice, VoiceProvider } from "./voice";

type Theme = "light" | "dark";
type Page = "overview" | "inbox" | "calls" | "tickets" | "customers" | "employees" | "console" | "performance";

const pages: Record<Role, Page[]> = {
  admin: ["overview", "inbox", "console", "calls", "tickets", "customers", "employees"],
  employee: ["inbox", "calls", "tickets", "performance"],
};
const phoneBar: Record<Role, Page[]> = { admin: ["overview", "inbox", "console", "tickets"], employee: pages.employee };
const icons = { overview: Home, inbox: Inbox, calls: PhoneCall, tickets: Ticket, customers: Contact, employees: Users, console: Mic, performance: BarChart3 };

export function App() {
  const { t } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("callai-theme");
    return saved === "dark" || saved === "light" ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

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
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    localStorage.setItem("callai-theme", next);
    setTheme(next);
  }

  if (status === "loading") return <div className="boot" role="status"><img src="/logo.png" alt="" /><span className="srOnly">{t("ui.loading")}</span></div>;
  if (status === "failed") return <div className="boot"><Errors codes={["offline"]} /><button className="button" onClick={() => void load()}>{t("ui.retry")}</button></div>;
  if (!user) return <LoginPage onLogin={setUser} theme={theme} onToggleTheme={toggleTheme} />;
  if (user.mustChangePassword) return <PasswordPage onDone={setUser} />;
  return <VoiceProvider key={user.id}><Shell user={user} onUser={setUser} theme={theme} onToggleTheme={toggleTheme} /></VoiceProvider>;
}

function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <Link to="/"><img src="/logo.png" alt="" /><strong>{t("app.name")}</strong></Link>
      <a href="https://www.muslimalramadan71.com/" target="_blank" rel="noreferrer">{t("app.by")}</a>
    </div>
  );
}

function Shell({ user, onUser, theme, onToggleTheme }: { user: User; onUser: (user: User | null) => void; theme: Theme; onToggleTheme: () => void }) {
  const { t, code } = useI18n();
  const route = useRoute();
  const voice = useVoice();
  const counts = useApi<{ waiting: number; tickets: number }>("/api/counts", 15);
  const [sheet, setSheet] = useState<"menu" | "password" | "logout" | null>(null);
  const allowed = pages[user.role];
  const page = allowed.find((item) => item === route.page);

  useEffect(() => {
    if (!page) navigate(`/${allowed[0]}`, true);
  }, [page]);
  useEffect(() => {
    setSheet(null);
    void counts.reload();
  }, [route.page, voice.ended]);

  async function logout() {
    await api("/api/logout", "POST");
    navigate("/", true);
    onUser(null);
  }

  const badge = (item: Page) => {
    const value = item === "inbox" ? counts.data?.waiting : item === "tickets" ? counts.data?.tickets : 0;
    return value ? <b className="count">{value}</b> : null;
  };
  const item = (name: Page) => {
    const Icon = icons[name];
    return <Link key={name} to={`/${name}`} current={page === name} className={name === "console" ? "navItem voice" : "navItem"}><Icon size={20} aria-hidden="true" /><span>{code("nav", name)}</span>{badge(name)}</Link>;
  };
  const askLogout = () => (voice.state === "idle" ? void logout() : setSheet("logout"));
  const account = <Account user={user} onUser={onUser} theme={theme} onToggleTheme={onToggleTheme} onPassword={() => setSheet("password")} onLogout={askLogout} />;
  const rest = allowed.filter((name) => !phoneBar[user.role].includes(name));

  const content: Record<Page, ReactNode> = {
    overview: <OverviewPage />, inbox: <InboxPage id={route.id} user={user} onChange={counts.reload} />, calls: <CallsPage id={route.id} query={route.query} user={user} />,
    tickets: <TicketsPage id={route.id} query={route.query} user={user} onChange={counts.reload} />, customers: <CustomersPage id={route.id} query={route.query} />,
    employees: <EmployeesPage user={user} />, console: <ConsolePage user={user} />, performance: <PerformancePage />,
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label={t("nav.main")}>{allowed.map(item)}</nav>
        {account}
      </aside>
      <header className="topbar"><Brand /><button className="avatarButton" onClick={() => setSheet("menu")} aria-label={t("app.account")}><Avatar name={user.name} /></button></header>
      <main>
        {user.demo && <p className="demoNote">{t("app.demo")}</p>}
        {page && content[page]}
      </main>
      {voice.state !== "idle" && page !== "console" && <Link to="/console" className="livePill"><Mic size={16} /> {t("app.callLive")} <bdi>{clock(voice.seconds)}</bdi></Link>}
      <nav className="phoneBar" aria-label={t("nav.main")}>
        {phoneBar[user.role].map(item)}
        {rest.length > 0 && <button className="navItem" onClick={() => setSheet("menu")} aria-current={rest.includes(page!) ? "page" : undefined}><Ellipsis size={20} aria-hidden="true" /><span>{t("nav.more")}</span></button>}
      </nav>
      {sheet === "menu" && <Sheet title={rest.length ? t("nav.more") : t("app.account")} onClose={() => setSheet(null)}>{rest.length > 0 && <nav className="menuList">{rest.map(item)}</nav>}{account}</Sheet>}
      {sheet === "password" && <ChangePassword onClose={() => setSheet(null)} onDone={onUser} />}
      {sheet === "logout" && <Confirm title={t("app.logout")} text={t("app.logoutLive")} action={t("app.logout")} onConfirm={logout} onClose={() => setSheet(null)} />}
    </div>
  );
}

function ChangePassword({ onClose, onDone }: { onClose: () => void; onDone: (user: User) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  return <Sheet small title={t("app.password")} onClose={onClose}><PasswordForm onDone={(user) => { onDone(user); onClose(); toast(t("pw.done")); }} /></Sheet>;
}

function Account({ user, onUser, theme, onToggleTheme, onPassword, onLogout }: { user: User; onUser: (user: User) => void; theme: Theme; onToggleTheme: () => void; onPassword: () => void; onLogout: () => void }) {
  const { t, code, lang, setLang } = useI18n();
  const toast = useToast();
  async function setAvailability(status: Availability) {
    try {
      onUser((await api<{ user: User }>("/api/me", "PATCH", { status })).user);
    } catch (error) {
      toast(code("err", codesOf(error)[0]), { bad: true });
    }
  }
  const ThemeIcon = theme === "light" ? Moon : Sun;
  return (
    <div className="account">
      <div className="who"><Avatar name={user.name} /><div><strong dir="auto">{user.name}</strong><small>{code("em", user.role)}</small></div></div>
      <Segmented label={t("availability.label")} value={user.status} onChange={(value) => void setAvailability(value)} options={(["available", "busy", "offline"] as const).map((value) => ({ value, label: code("availability", value) }))} />
      <div className="accountActions">
        <button onClick={() => setLang(lang === "ar" ? "en" : "ar")} lang={lang === "ar" ? "en" : "ar"}><Languages size={18} /> {t("app.language")}</button>
        <button onClick={onToggleTheme}><ThemeIcon size={18} /> {t(theme === "light" ? "app.dark" : "app.light")}</button>
        <button onClick={onPassword}><KeyRound size={18} /> {t("app.password")}</button>
        <button onClick={onLogout}><LogOut size={18} /> {t("app.logout")}</button>
      </div>
    </div>
  );
}
