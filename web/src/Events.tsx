import { useEffect, useRef, useState } from "react";
import type { EventRow } from "./api";
import { shortClock, societyColor } from "./api";

interface Props {
  events: EventRow[];
  filterSociety: string | null;
  onlyAgent: string | null;
  onAgent: (sid: string, aid: string) => void;
  label: (sid: string) => string;
}

export function EventStream({ events, filterSociety, onlyAgent, onAgent, label }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [stick, setStick] = useState(true);
  const rows = events.filter(
    (e) => (!filterSociety || e.society === filterSociety) && (!onlyAgent || e.actor === onlyAgent || e.target === onlyAgent),
  );

  useEffect(() => {
    if (stick && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [rows.length, stick]);

  return (
    <div
      ref={box}
      style={{ height: "100%", overflow: "auto" }}
      onScroll={(e) => {
        const el = e.currentTarget;
        setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
      }}
    >
      {rows.length === 0 && <div className="empty">No events yet for this selection.</div>}
      {rows.map((e) => (
        <div className={`ev t-${e.type}`} key={e.seq} title={`${label(e.society)} · ${e.type} · event #${e.seq}`}>
          <span className="when">{shortClock(e.tick)}</span>
          <span className="sw" style={{ background: societyColor(e.society) }} />
          <span className="txt">
            {e.actor ? (
              <>
                <a onClick={() => onAgent(e.society, e.actor!)}>{e.actor}</a>
                {e.text.startsWith(e.actor) ? e.text.slice(e.actor.length) : ` · ${e.text}`}
              </>
            ) : (
              e.text
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
