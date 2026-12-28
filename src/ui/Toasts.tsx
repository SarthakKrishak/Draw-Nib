import { X } from "lucide-react";
import { dismiss, useNib, type Toast } from "../state/store";
import { useHotArea } from "./parts";

export function Toasts() {
  const toasts = useNib((s) => s.toasts);
  return <div className="nib-toasts">{toasts.map((t) => <Item key={t.id} toast={t} />)}</div>;
}

function Item({ toast }: { toast: Toast }) {
  const ref = useHotArea<HTMLDivElement>();
  return (
    <div ref={ref} className="nib-panel nib-toast" role="status">
      <div>
        <strong>{toast.title}</strong>
        {toast.body && <p>{toast.body}</p>}
        {toast.progress !== undefined && <progress max={100} value={toast.progress} aria-label={toast.title} />}
        {toast.action && (
          <p className="nib-answers">
            <button type="button" className={toast.later ? "nib-cta" : "nib-link"} onClick={() => { dismiss(toast.id); toast.action!.run(); }}>{toast.action.label}</button>
            {toast.later && <button type="button" className="nib-cta" data-quiet onClick={() => dismiss(toast.id)}>{toast.later}</button>}
          </p>
        )}
      </div>
      {toast.progress === undefined && <button type="button" className="nib-button" aria-label="Dismiss" onClick={() => dismiss(toast.id)}><X strokeWidth={1.6} /></button>}
    </div>
  );
}
