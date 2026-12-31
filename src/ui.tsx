import { AlertTriangle, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, Search, X } from "lucide-react";
import { createContext, FormEvent, MouseEvent, ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { codesOf } from "./api";
import { useI18n } from "./i18n";
import { navigate } from "./router";
import type { Call, CallStatus, Line, Priority, Stage } from "./types";

export type Tone = "neutral" | "blue" | "green" | "amber" | "red";

export function Link({ to, className, children, current }: { to: string; className?: string; children: ReactNode; current?: boolean }) {
  function click(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    navigate(to);
  }
  return <a href={to} className={className} onClick={click} aria-current={current ? "page" : undefined}>{children}</a>;
}

export function PageHead({ title, lead, children }: { title: string; lead: string; children?: ReactNode }) {
  const { t } = useI18n();
  const name = t("app.name");
  useEffect(() => {
    document.title = `${title} · ${name}`;
  }, [title, name]);
  return (
    <header className="pageHead">
      <div><h1>{title}</h1><p>{lead}</p></div>
      {children && <div className="pageActions">{children}</div>}
    </header>
  );
}

export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;

const callTones: Record<CallStatus, Tone> = { live: "blue", ai_resolved: "green", waiting: "amber", in_progress: "blue", resolved: "green", incomplete: "neutral", failed: "red" };
export function CallBadge({ status }: { status: CallStatus }) {
  const { code } = useI18n();
  return <Badge tone={callTones[status]}>{code("call", status)}</Badge>;
}

const priorityTones: Record<Priority, Tone> = { high: "red", medium: "amber", low: "neutral" };
export function PriorityBadge({ priority }: { priority: Priority }) {
  const { code } = useI18n();
  return <Badge tone={priorityTones[priority]}>{code("tk", priority)}</Badge>;
}

export function Avatar({ name, tone = "" }: { name: string; tone?: "" | "amber" }) {
  return <span className={`avatar ${tone}`} aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>;
}

export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{text && <p>{text}</p>}{children}</div>;
}

export function Errors({ codes }: { codes: string[] | null }) {
  const { code } = useI18n();
  if (!codes?.length) return null;
  return <div className="errors" role="alert"><AlertTriangle size={18} /><div>{codes.map((item) => <p key={item}>{code("err", item)}</p>)}</div></div>;
}

// Loading, failed and ready states for anything read from the server.
export function Loaded<T>({ from, children }: { from: { data: T | null; errors: string[] | null; reload: () => void }; children: (data: T) => ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      {from.errors && <div className="loadError"><Errors codes={from.errors} /><button className="button" onClick={from.reload}>{t("ui.retry")}</button></div>}
      {from.data ? children(from.data) : !from.errors && <div className="skeleton" role="status"><span className="srOnly">{t("ui.loading")}</span><i /><i /><i /></div>}
    </>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((item) => <button key={item.value} type="button" aria-pressed={value === item.value} onClick={() => onChange(item.value)}>{item.label}</button>)}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="search"><Search size={18} aria-hidden="true" /><input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>;
}

export function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return <label className={`field ${wide ? "wide" : ""}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Select({ label, value, onChange, options, bare }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][]; bare?: boolean }) {
  const control = <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={bare ? label : undefined}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>;
  return bare ? control : <Field label={label}>{control}</Field>;
}

// Side panel on wide screens and bottom sheet on phones. The browser's own
// dialog keeps focus inside and closes on Escape.
export function Sheet({ title, onClose, children, small, kind = small ? "small" : "" }: { title: string; onClose: () => void; children: ReactNode; small?: boolean; kind?: "" | "small" | "menu" | "find" }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Start in the first field, except on phones where the keyboard would cover the form.
    if (matchMedia("(min-width: 861px)").matches) dialog.querySelector<HTMLElement>(".form input, .form textarea, .finder input")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={`sheet ${kind}`} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (kind === "menu" || kind === "find") event.target === ref.current && onClose(); }}>
      <header><h2 id={id}>{title}</h2><button className="iconButton" onClick={onClose} aria-label={t("ui.close")}><X size={20} /></button></header>
      <div className="sheetBody">{children}</div>
    </dialog>
  );
}

// Runs a save, shows its errors in place, and blocks a second click meanwhile.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[] | null>(null);
  const lock = useRef(false);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setErrors(null);
    try {
      await work();
    } catch (error) {
      setErrors(codesOf(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, errors, run };
}

export function Form({ onSubmit, onCancel, submit, children }: { onSubmit: () => Promise<void>; onCancel?: () => void; submit?: string; children: ReactNode }) {
  const { t } = useI18n();
  const { busy, errors, run } = useAction();
  return (
    <form className="form" onSubmit={(event: FormEvent) => { event.preventDefault(); void run(onSubmit); }}>
      {children}
      <Errors codes={errors} />
      <div className="formActions">
        {onCancel && <button type="button" className="button" onClick={onCancel} disabled={busy}>{t("ui.cancel")}</button>}
        <button className="button primary" disabled={busy}>{busy ? t("ui.saving") : submit ?? t("ui.save")}</button>
      </div>
    </form>
  );
}

export function Confirm({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const { t } = useI18n();
  const { busy, errors, run } = useAction();
  return (
    <Sheet small title={title} onClose={onClose}>
      <p className="muted">{text}</p>
      <Errors codes={errors} />
      <div className="formActions">
        <button className="button" onClick={onClose} disabled={busy}>{t("ui.cancel")}</button>
        <button className="button danger" onClick={() => void run(onConfirm)} disabled={busy}>{action}</button>
      </div>
    </Sheet>
  );
}

type Toast = { id: number; text: string; undo?: () => void; bad?: boolean };
const ToastContext = createContext<(text: string, options?: { undo?: () => void; bad?: boolean }) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback((text: string, options = {}) => setToast({ id: Date.now(), text, ...options }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.undo || toast.bad ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status">
        {toast && (
          <div className="toast" key={toast.id}>
            {toast.bad ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}<span>{toast.text}</span>
            {toast.undo && <button onClick={() => { toast.undo!(); setToast(null); }}>{t("ui.undo")}</button>}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast(t("ui.copied"));
    } catch {
      toast(t("ui.copyFailed"), { bad: true });
    }
  }
  return <button type="button" className="button" onClick={() => void copy()}><Copy size={16} /> {t("ui.copy")}</button>;
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (page: number) => void }) {
  const { t, lang } = useI18n();
  if (total <= pageSize) return null;
  const Back = lang === "ar" ? ChevronRight : ChevronLeft;
  const Forward = lang === "ar" ? ChevronLeft : ChevronRight;
  return (
    <nav className="pager">
      <span>{t("ui.range", { from: page * pageSize + 1, to: Math.min(total, (page + 1) * pageSize), total })}</span>
      <button className="iconButton" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={t("ui.previous")}><Back size={18} /></button>
      <button className="iconButton" disabled={(page + 1) * pageSize >= total} onClick={() => onPage(page + 1)} aria-label={t("ui.next")}><Forward size={18} /></button>
    </nav>
  );
}

const stages: Stage[] = ["identity", "pin", "service", "handoff"];
// The steps of a banking call. "done" is worked out from verification, because
// a call can jump from any step to an employee.
export function StageTrack({ stage, verified, idle }: { stage: Stage; verified: boolean; idle?: boolean }) {
  const { t, code } = useI18n();
  const at = stages.indexOf(stage);
  return (
    <ol className="track" aria-label={t("co.steps")}>
      {stages.map((item, index) => {
        const done = !idle && index < at && (verified || (item === "identity" && stage === "pin"));
        const now = !idle && index === at;
        return <li key={item} className={done ? "done" : now ? "now" : ""} aria-current={now ? "step" : undefined}><i>{done ? <Check size={14} strokeWidth={3} /> : index + 1}</i><span>{code("co", item)}</span></li>;
      })}
    </ol>
  );
}

export function Transcript({ lines }: { lines: Line[] }) {
  const { t } = useI18n();
  return (
    <ol className="transcript">
      {lines.map((line, index) => (
        <li key={index} className={line.role}>
          <small>{t(line.role === "caller" ? "calls.caller" : "calls.agent")}</small>
          {line.hidden ? <p className="hiddenLine">{t("calls.hidden")}</p> : <p dir="auto">{line.text}</p>}
        </li>
      ))}
    </ol>
  );
}

export function useCallText() {
  const { t, code, list } = useI18n();
  return {
    name: (call: Call) => call.customerName ?? (call.claimedName ? t("calls.unverified", { name: call.claimedName }) : t("calls.unknown")),
    topics: (call: Call) => (call.topics.length ? list(call.topics.map((topic) => code("topic", topic))) : "—"),
    summary: (call: Call) => [
      call.customerId ? t("sum.verified") : call.claimedName ? t("sum.claimed", { name: call.claimedName }) : t("sum.unknown"),
      call.topics.length && t("sum.topics", { list: list(call.topics.map((topic) => code("topic", topic))) }),
      call.offers.length && t("sum.offers", { n: call.offers.length }),
    ].filter(Boolean).join(" "),
  };
}
