import { Eye, EyeOff, Languages, Mic } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { User } from "../types";
import { Errors, Field, Form, useAction } from "../ui";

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

export function LoginPage({ onLogin }: { onLogin: (user: User) => void }) {
  const { t, lang, setLang } = useI18n();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const { busy, errors, run } = useAction();
  useEffect(() => {
    document.title = t("app.name");
  }, [t]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => onLogin((await api<{ user: User }>("/api/login", "POST", { login, password })).user));
  }

  return (
    <div className="login">
      <header>
        <div className="brand"><span><img src="/logo.png" alt="" /><strong>{t("app.name")}</strong></span><a href="https://www.muslimalramadan71.com/" target="_blank" rel="noreferrer">{t("app.by")}</a></div>
        <button className="button" lang={lang === "ar" ? "en" : "ar"} onClick={() => setLang(lang === "ar" ? "en" : "ar")}><Languages size={18} /> {t("app.language")}</button>
      </header>
      <main className="panel hero">
        <figure aria-label={t("login.sample")}>
          <h2>{t("login.pitch")}</h2>
          <div className="scene"><p className="said agent">{t("login.s2")}</p><div className="orb"><i /><i /><span><Mic size={64} strokeWidth={1.5} /></span></div><p className="said caller">{t("login.s3")}</p><p className="said agent last">{t("login.s4")}</p></div>
        </figure>
        <form className="form" onSubmit={submit}>
          <div><h1>{t("login.title")}</h1><p className="muted">{t("login.lead")}</p></div>
          <Field label={t("login.name")}><input dir="ltr" value={login} onChange={(event) => setLogin(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
          <Field label={t("login.password")}><PasswordInput value={password} onChange={setPassword} autoComplete="current-password" /></Field>
          <Errors codes={errors} />
          <button className="button primary big" disabled={busy}>{t(busy ? "login.busy" : "login.title")}</button>
          <small className="muted">{t("login.help")}</small>
        </form>
      </main>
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
