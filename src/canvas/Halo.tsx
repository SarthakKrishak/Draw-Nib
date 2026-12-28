import { useEffect, useRef } from "react";
import { cursorToCss, on, setFollowCursor } from "../native";
import type { Vec } from "../engine/types";

/** A soft disc that follows the mouse, so an audience can find it. */
export function Halo() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const move = (p: Vec) => {
      if (!ref.current) return;
      ref.current.style.opacity = "1";
      ref.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
    };
    // The page sees the mouse only while drawing, so Windows is asked as well.
    const own = (e: PointerEvent) => move({ x: e.clientX, y: e.clientY });
    window.addEventListener("pointermove", own);
    const stop = on("cursor", (p) => p && move(cursorToCss(p)));
    void setFollowCursor(true);
    return () => {
      window.removeEventListener("pointermove", own);
      stop();
      void setFollowCursor(false);
    };
  }, []);
  return <div ref={ref} className="nib-halo" />;
}
