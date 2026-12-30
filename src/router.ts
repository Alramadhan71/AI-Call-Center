import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
window.addEventListener("popstate", emit);

export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  const samePage = to.split(/[/?]/)[1] === location.pathname.split("/")[1];
  history[replace ? "replaceState" : "pushState"](null, "", to);
  if (!samePage) window.scrollTo(0, 0);
  emit();
}

export function useRoute() {
  const href = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => location.pathname + location.search);
  const [path, search = ""] = href.split("?");
  const [, page = "", id = ""] = path.split("/");
  return { page, id, query: new URLSearchParams(search) };
}
