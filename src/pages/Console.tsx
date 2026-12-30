import { ArrowRightLeft, Mic, MicOff, PhoneOff, Plus, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, useApi } from "../api";
import { clock, useI18n } from "../i18n";
import type { Settings, User } from "../types";
import { Avatar, Badge, CallBadge, Empty, Errors, Field, Form, Link, Loaded, PageHead, Select, Sheet, StageTrack, Transcript, useCallText, useToast } from "../ui";
import { useVoice } from "../voice";
import { TicketSheet } from "./Tickets";

const dialects = ["Saudi Arabic", "Gulf Arabic", "Egyptian Arabic", "Levantine Arabic", "Modern Standard Arabic"];

export function ConsolePage({ user }: { user: User }) {
  const { t, code } = useI18n();
  const { summary } = useCallText();
  const voice = useVoice();
  const settings = useApi<{ settings: Settings }>("/api/settings");
  const [sheet, setSheet] = useState<"settings" | "ticket" | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const live = voice.state === "listening" || voice.state === "speaking";
  const idle = voice.state === "idle";
  const status = voice.muted && voice.state === "listening" ? "muted" : voice.state;

  // Follow the conversation unless the reader scrolled up.
  useEffect(() => {
    const box = bottom.current?.parentElement;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 200) box.scrollTop = box.scrollHeight;
  }, [voice.lines.length]);

  return (
    <>
      <PageHead title={t("nav.console")} lead={t("co.lead")}><button className="button" onClick={() => setSheet("settings")} disabled={!settings.data}><Settings2 size={18} /> {t("co.settings")}</button></PageHead>
      {!user.voiceReady && <section className="panel"><Empty title={t("co.notReady")} text={t("co.notReadyText")} /></section>}
      <Errors codes={voice.error ? [voice.error] : null} />
      <StageTrack stage={voice.stage} verified={voice.verified} idle={idle && !voice.ended} />
      <div className="console">
        <section className={`panel callPanel ${voice.state}`}>
          {idle && voice.ended ? (
            <div className="afterCall">
              <h2>{t("co.ended")}</h2><CallBadge status={voice.ended.status} /><p>{summary(voice.ended)}</p><small><bdi>{clock(voice.ended.durationSec)}</bdi></small>
              <Link to={`/calls/${voice.ended.id}`} className="button">{t("co.openCall")}</Link>
              <button className="button" onClick={() => setSheet("ticket")}><Plus size={18} /> {t("calls.newTicket")}</button>
              <button className="button primary" onClick={voice.reset}>{t("co.newCall")}</button>
            </div>
          ) : (
            <>
              <Meter />
              <div className="callState" role="status"><strong>{code("co", status)}</strong>{idle ? <span>{t("co.idleText")}</span> : <bdi>{clock(voice.seconds)}</bdi>}</div>
              {voice.attemptsLeft !== null && <Badge tone="amber">{t("co.attempts", { n: voice.attemptsLeft })}</Badge>}
              {voice.offerSaved && <Badge tone="green">{t("co.offerSaved")}</Badge>}
              {voice.stage === "handoff" && !idle && <p className="muted">{t("co.handedOver")}</p>}
              {idle ? (
                <button className="button primary big" disabled={!user.voiceReady || !settings.data} onClick={() => voice.start(settings.data!.settings.dialect)}><Mic size={20} /> {t("co.start")}</button>
              ) : (
                <div className="callButtons">
                  <button onClick={voice.toggleMute} disabled={!live} aria-pressed={voice.muted}><i>{voice.muted ? <MicOff size={20} /> : <Mic size={20} />}</i>{t(voice.muted ? "co.unmute" : "co.mute")}</button>
                  <button onClick={voice.transfer} disabled={!live || voice.stage === "handoff"}><i><ArrowRightLeft size={20} /></i>{t("co.transfer")}</button>
                  <button className="end" onClick={voice.end} disabled={voice.state === "ending"}><i><PhoneOff size={20} /></i>{t("co.end")}</button>
                </div>
              )}
            </>
          )}
        </section>
        <section className="panel linesPanel"><h2>{t("calls.transcript")}</h2><div className="linesBox">{voice.lines.length ? <Transcript lines={voice.lines} /> : <p className="muted">{t("co.transcriptEmpty")}</p>}<div ref={bottom} /></div></section>
        <section className="panel">
          <h2>{t("co.customer")}</h2>
          {voice.customer ? (
            <>
              <div className="person"><Avatar name={voice.customer.name} /><div><strong dir="auto">{voice.customer.name}</strong><small><bdi>{voice.customer.accountNumber}</bdi></small></div></div>
              <dl className="facts single"><div><dt>{t("cu.balance")}</dt><dd><bdi>{voice.customer.balance}</bdi></dd></div><div><dt>{t("cu.card")}</dt><dd>{code("cu", voice.customer.cardStatus)}</dd></div><div><dt>{t("cu.offers")}</dt><dd dir="auto">{voice.customer.offers.map((offer) => offer.title).join(" · ") || t("ui.none")}</dd></div></dl>
            </>
          ) : <p className="muted">{t("co.customerEmpty")}</p>}
        </section>
      </div>
      {sheet === "settings" && <Loaded from={settings}>{(data) => <SettingsSheet settings={data.settings} onClose={() => setSheet(null)} onSaved={settings.reload} />}</Loaded>}
      {sheet === "ticket" && voice.ended && <TicketSheet user={user} call={voice.ended} onClose={() => setSheet(null)} onSaved={() => {}} />}
    </>
  );
}

const shape = [0.35, 0.6, 0.85, 1, 0.75, 1, 0.85, 0.6, 0.35];

// Drawn outside React state: the level changes many times a second.
function Meter() {
  const { state, level } = useVoice();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (time: number) => {
      const target = state === "speaking" ? (calm ? 0.6 : 0.55 + 0.3 * Math.sin(time / 180)) : state === "listening" ? level.current : 0;
      shown += (target - shown) * 0.2;
      [...box.current!.children].forEach((bar, index) => {
        const wave = calm || state !== "speaking" ? 1 : 0.75 + 0.25 * Math.sin(time / 130 + index * 1.3);
        (bar as HTMLElement).style.transform = `scaleY(${0.08 + 0.92 * shown * shape[index] * wave})`;
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [state]);
  return <div className="meter" ref={box} aria-hidden="true">{shape.map((_, index) => <i key={index} />)}</div>;
}

function SettingsSheet({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t, code } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(settings);
  async function save() {
    await api("/api/settings", "PATCH", form);
    await onSaved();
    onClose();
    toast(t("co.settingsSaved"));
  }
  return (
    <Sheet title={t("co.settings")} onClose={onClose}>
      <Form onSubmit={save} onCancel={onClose}>
        <Field wide label={t("co.dialect")}><select value={form.dialect} onChange={(event) => setForm({ ...form, dialect: event.target.value })}>{dialects.map((item) => <option key={item} value={item}>{code("dialect", item)}</option>)}</select></Field>
        <label className="check wide"><input type="checkbox" checked={form.storeTranscripts} onChange={(event) => setForm({ ...form, storeTranscripts: event.target.checked })} /><span>{t("co.store")}<small>{t("co.storeHint")}</small></span></label>
        <Select label={t("co.retention")} value={String(form.retentionDays)} onChange={(value) => setForm({ ...form, retentionDays: Number(value) })} options={["7", "30", "90"].map((n) => [n, n === "7" ? t("ov.7") : t("co.days", { n })])} />
      </Form>
    </Sheet>
  );
}
