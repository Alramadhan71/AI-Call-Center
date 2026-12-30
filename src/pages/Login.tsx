import { Eye, EyeOff, Languages, Moon, Sun } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { Line, User } from "../types";
import { Errors, Field, Form, StageTrack, Transcript, useAction } from "../ui";

function PasswordInput({ value, onChange, autoComplete }: { value: string; onChange: (value: string) => void; autoComplete: string }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="passwordInput">
      <input dir="ltr" type={shown ? "text" : "password"} value={value} onChange={(event) => onChange(event.target.value)} autoComplete={autoComplete} required />
      <button type="button" onClick={() => setShown(!shown)} aria-label={t(shown ? "login.hide" : "login.show")}><Icon size={18} /></button>
    </div>
  );
}

export function LoginPage({ onLogin, theme, onToggleTheme }: { onLogin: (user: User) => void; theme: string; onToggleTheme: () => void }) {
  const { t, lang, setLang } = useI18n();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const { busy, errors, run } = useAction();
  useEffect(() => {
    document.title = t("app.name");
  }, [t]);
  const ThemeIcon = theme === "light" ? Moon : Sun;
  const sample: Line[] = [
    { role: "agent", at: "", text: t("login.s1") }, { role: "caller", at: "", text: "", hidden: true },
    { role: "agent", at: "", text: t("login.s2") }, { role: "caller", at: "", text: t("login.s3") }, { role: "agent", at: "", text: t("login.s4") },
  ];

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => onLogin((await api<{ user: User }>("/api/login", "POST", { login, password })).user));
  }

  return (
    <div className="login">
      <section className="loginMain">
        <header>
          <div className="brand"><span><img src="/logo.png" alt="" /><strong>{t("app.name")}</strong></span><a href="https://www.muslimalramadan71.com/" target="_blank" rel="noreferrer">{t("app.by")}</a></div>
          <div className="loginTools">
            <button className="button quiet" lang={lang === "ar" ? "en" : "ar"} onClick={() => setLang(lang === "ar" ? "en" : "ar")}><Languages size={18} /> {t("app.language")}</button>
            <button className="iconButton" onClick={onToggleTheme} aria-label={t(theme === "light" ? "app.dark" : "app.light")}><ThemeIcon size={18} /></button>
          </div>
        </header>
        <form className="form" onSubmit={submit}>
          <div>{lang === "en" && <p className="tagline">AI call center</p>}<h1>{t("login.title")}</h1><p className="muted">{t("login.lead")}</p></div>
          <Field label={t("login.name")}><input dir="ltr" value={login} onChange={(event) => setLogin(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
          <Field label={t("login.password")}><PasswordInput value={password} onChange={setPassword} autoComplete="current-password" /></Field>
          <Errors codes={errors} />
          <button className="button primary big" disabled={busy}>{t(busy ? "login.busy" : "login.title")}</button>
          <small className="muted">{t("login.help")}</small>
        </form>
      </section>
      <aside className="loginSide">
        <h2>{t("login.pitch")}</h2>
        <figure><figcaption>{t("login.sample")}</figcaption><StageTrack stage="service" verified /><Transcript lines={sample} /></figure>
      </aside>
    </div>
  );
}

export function PasswordForm({ onDone }: { onDone: (user: User) => void }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  return (
    <Form onSubmit={async () => onDone((await api<{ user: User }>("/api/password", "POST", { current, next })).user)}>
      <Field label={t("pw.current")}><PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" /></Field>
      <Field label={t("pw.next")} hint={t("pw.hint")}><PasswordInput value={next} onChange={setNext} autoComplete="new-password" /></Field>
    </Form>
  );
}

export function PasswordPage({ onDone }: { onDone: (user: User) => void }) {
  const { t } = useI18n();
  return <div className="boot"><section className="panel narrow"><h1>{t("pw.title")}</h1><p className="muted">{t("pw.first")}</p><PasswordForm onDone={onDone} /></section></div>;
}
