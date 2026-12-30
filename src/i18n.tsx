import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { strings, StringKey } from "./strings";

export type Lang = "en" | "ar";

function savedLang(): Lang {
  const saved = localStorage.getItem("callai-lang");
  if (saved === "ar" || saved === "en") return saved;
  return navigator.language.toLowerCase().startsWith("ar") ? "ar" : "en";
}

function build(lang: Lang) {
  const locale = lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB";
  const dayTime = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const hour = new Intl.DateTimeFormat(locale, lang === "ar" ? { hour: "numeric" } : { hour: "numeric", minute: "2-digit" });
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const list = new Intl.ListFormat(locale, { type: "conjunction" });

  function t(key: StringKey, values: Record<string, string | number> = {}) {
    return Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), strings[key][lang === "ar" ? 1 : 0]);
  }
  return {
    lang, t,
    // For keys built from server values, such as `call.${status}`.
    code: (group: string, value: string) => {
      const key = `${group}.${value}`;
      return key in strings ? t(key as StringKey) : value;
    },
    when: (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? time : dayTime).format(new Date(iso)),
    time: (iso: string) => time.format(new Date(iso)),
    hour: (iso: string) => hour.format(new Date(iso)),
    day: (iso: string) => day.format(new Date(iso)),
    list: (items: string[]) => list.format(items),
    ago: (iso: string) => {
      const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
      if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
      if (Math.abs(minutes) < 1440) return relative.format(Math.round(minutes / 60), "hour");
      return relative.format(Math.round(minutes / 1440), "day");
    },
  };
}

type I18n = ReturnType<typeof build> & { setLang: (lang: Lang) => void };
const Context = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(savedLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  const value = useMemo(() => ({
    ...build(lang),
    setLang: (next: Lang) => {
      localStorage.setItem("callai-lang", next);
      setLang(next);
    },
  }), [lang]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useI18n = () => useContext(Context)!;
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;
