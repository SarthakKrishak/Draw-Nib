import { createContext, useContext, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { Popover as P, Tooltip as T } from "radix-ui";
import { useNib } from "../state/store";
import { setHotAreas } from "../native";

export type PopSide = "top" | "bottom" | "left" | "right";

/** Popups open away from the edge the toolbar is docked to. */
export const Side = createContext<PopSide>("top");

/** Radix wants pixel offsets, while the interface is sized in rem. */
export const rem = (n: number) => (n / 16) * parseFloat(getComputedStyle(document.documentElement).fontSize);

/**
 * Popups stay on the monitor the toolbar is on. The window itself spans all of
 * them, including the dead corners between monitors of different sizes.
 */
export const home = () => ({ collisionBoundary: document.querySelector(".nib-ui"), collisionPadding: rem(8) });

/** While a menu is open Nib takes every click, so a click outside closes it. */
export function useOpen(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    useNib.setState((s) => ({ open: s.open + 1 }));
    return () => void useNib.setState((s) => ({ open: s.open - 1 }));
  }, [open]);
}

export function Tip({ label, keys, side, children }: { label: string; keys?: string; side?: PopSide; children: ReactNode }) {
  const toolbarSide = useContext(Side);
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content className="nib-tip" side={side ?? toolbarSide} sideOffset={rem(6)} {...home()}>
          {label}
          {keys && <span> — {keys}</span>}
          <T.Arrow className="nib-tip-arrow" width={rem(10)} height={rem(5)} />
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

interface ButtonProps extends Omit<ComponentProps<"button">, "title"> {
  label: string;
  keys?: string;
  active?: boolean;
  side?: PopSide;
}

export function IconButton({ label, keys, active, side, className, children, ...rest }: ButtonProps) {
  return (
    <Tip label={label} keys={keys} side={side}>
      <button type="button" aria-label={label} aria-pressed={active}
        // A click should not leave a focus ring behind once a hotkey is used.
        onMouseDown={(e) => e.preventDefault()} className={`nib-button ${className ?? ""}`} data-active={active || undefined} {...rest}>
        {children}
      </button>
    </Tip>
  );
}

export function Pop({ open, onOpenChange, trigger, side, align = "center", className, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  side?: PopSide;
  align?: "start" | "center" | "end";
  className?: string;
  children: ReactNode;
}) {
  const toolbarSide = useContext(Side);
  useOpen(open);
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content className={`nib-panel nib-pop ${className ?? ""}`} side={side ?? toolbarSide} align={align} sideOffset={rem(8)} {...home()}
          onCloseAutoFocus={(e) => e.preventDefault()}>
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

// ── Hot areas ────────────────────────────────────────────────────────────────

const hot = new Set<Element>();
let queued = false;

/** Tell the native side which parts stay clickable while you use other apps. */
export function publishHotAreas(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const pad = 4;
    void setHotAreas(
      [...hot].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => ({ x: r.x - pad, y: r.y - pad, w: r.width + pad * 2, h: r.height + pad * 2 })),
    );
  });
}

export function useHotArea<E extends Element>() {
  const ref = useRef<E>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    hot.add(el);
    const watch = new ResizeObserver(publishHotAreas);
    watch.observe(el);
    return () => {
      watch.disconnect();
      hot.delete(el);
      publishHotAreas();
    };
  }, []);
  return ref;
}
