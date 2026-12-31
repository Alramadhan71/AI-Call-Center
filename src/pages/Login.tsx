import { Eye, EyeOff } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { DotSphere } from "../dots";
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

// The assistant's greeting, typed letter by letter once. The full text always
// holds its place, so the form below never moves.
function Greeting() {
  const { t } = useI18n();
  const hello = [...t("login.hello")];
  const me = [...t("login.me")];
  const echoes = 3;
  const first = hello.length + echoes + 1;
  const total = first + me.length;
  const [typed, setTyped] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? total : 0));
  useEffect(() => {
    if (typed > total) return;
    const pause = typed === 0 ? 450 : typed === first ? 420 : typed === total ? 900 : typed >= hello.length && typed < first ? 190 : 120;
    const timer = window.setTimeout(() => setTyped(typed + 1), pause);
    return () => window.clearTimeout(timer);
  }, [typed, total, first, hello.length]);

  const caret = <em />;
  const helloLine = (count: number) => <>{hello.slice(0, count).join("")}{Array.from({ length: Math.max(0, Math.min(echoes, count - hello.length)) }, (_, i) => <i key={i}>{t("login.echo")}</i>)}{count >= first && <b>{t("login.mark")}</b>}</>;
  return (
    <h1 aria-label={`${t("login.hello")}${t("login.mark")} ${t("login.me")}`}>
      <span aria-hidden="true"><s>{helloLine(first)}</s><u>{helloLine(typed)}{typed < first && caret}</u></span>
      <strong aria-hidden="true"><s>{t("login.me")}</s><u>{me.slice(0, Math.max(0, typed - first)).join("")}{typed >= first && typed <= total && caret}</u></strong>
    </h1>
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
        <button className="button" lang={lang === "ar" ? "en" : "ar"} onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{t("app.language")}</button>
      </header>
      <main>
        <div className="voiceDots"><DotSphere /></div>
        <form className="form" onSubmit={submit}>
          <Greeting key={lang} />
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
