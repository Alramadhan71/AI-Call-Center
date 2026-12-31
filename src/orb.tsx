import { ReactNode, useEffect, useRef } from "react";
import { useVoice } from "./voice";

// The assistant itself. Its rings follow the caller's voice, or pulse while it
// speaks. Drawn outside React state: the level changes many times a second.
export function Orb({ children }: { children: ReactNode }) {
  const { state, level } = useVoice();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state === "idle") return box.current!.style.setProperty("--level", "0");
    let frame = 0;
    let shown = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (time: number) => {
      const target = state === "speaking" ? (calm ? 0.5 : 0.55 + 0.4 * Math.sin(time / 190)) : state === "listening" ? level.current : 0.1;
      shown += (target - shown) * 0.18;
      box.current?.style.setProperty("--level", shown.toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [state]);
  return <div className={`orb ${state}`} ref={box}><i /><i /><span>{children}</span></div>;
}
