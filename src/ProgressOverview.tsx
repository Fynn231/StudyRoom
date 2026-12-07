import { useEffect, useState } from "react";
import { usePrivateKey, usePrivateStorage, STORED_EVENT } from "./privateStorage.js";
import { SYNCED_EVENT } from "./ProgressSync.js";
import { loadSessions, SESSIONS_KEY, type SessionRecord } from "./sessionRecords.js";

const WEEKS = 12;
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
/** Twelve calendar weeks, Monday first, ending with the current one. */
export function studyDays(sessions: SessionRecord[], now: Date) {
  const minutes = new Map<string, number>();
  for (const s of sessions) {
    const key = dayKey(new Date(s.completedAt));
    minutes.set(key, (minutes.get(key) ?? 0) + s.focusedMs / 60000);
  }
  const monday = (now.getDay() + 6) % 7;
  return Array.from({ length: WEEKS * 7 }, (_, i) => {
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - monday - (WEEKS - 1) * 7 + i,
    );
    const total = Math.round(minutes.get(dayKey(date)) ?? 0);
    return {
      date,
      minutes: total,
      future: date > now,
      level: total === 0 ? 0 : total < 30 ? 1 : total < 60 ? 2 : total < 120 ? 3 : 4,
    };
  });
}
const time = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;

export function ProgressOverview() {
  const storage = usePrivateStorage(),
    key = usePrivateKey(SESSIONS_KEY);
  const [sessions, setSessions] = useState(() => loadSessions(storage).sessions);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    const read = () => setSessions(loadSessions(storage).sessions);
    const stored = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) read();
    };
    window.addEventListener(STORED_EVENT, stored);
    window.addEventListener("storage", read);
    window.addEventListener(SYNCED_EVENT, read);
    return () => {
      window.removeEventListener(STORED_EVENT, stored);
      window.removeEventListener("storage", read);
      window.removeEventListener(SYNCED_EVENT, read);
    };
  }, [storage, key]);
  const days = studyDays(sessions, new Date());
  const week = days.slice(-7);
  const total = week.reduce((sum, d) => sum + d.minutes, 0);
  const active = week.filter((d) => d.minutes > 0).length;
  const all = days.reduce((sum, d) => sum + d.minutes, 0);
  const day = picked === null ? null : days[picked];
  return (
    <section className="progress-overview" aria-labelledby="progress-overview-title">
      <h2 id="progress-overview-title">Focus time, last 12 weeks</h2>
      <dl>
        <div>
          <dt>This week</dt>
          <dd>{time(total)}</dd>
        </div>
        <div>
          <dt>Days studied this week</dt>
          <dd>{active} of 7</dd>
        </div>
        <div>
          <dt>Last 12 weeks</dt>
          <dd>{time(all)}</dd>
        </div>
      </dl>
      <div
        className="heatmap"
        role="img"
        aria-label={`${time(all)} of focus on ${days.filter((d) => d.minutes > 0).length} days in the last 12 weeks. Each session is listed under Completed sessions.`}
        onPointerLeave={() => setPicked(null)}
      >
        {days.map((d, i) => (
          <i
            key={i}
            data-level={d.future ? "future" : d.level}
            onPointerEnter={() => !d.future && setPicked(i)}
            onPointerDown={() => !d.future && setPicked(i)}
          />
        ))}
      </div>
      <p className="heatmap-note">
        <span>
          {day
            ? `${day.date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}: ${day.minutes ? time(day.minutes) : "no focus time"}`
            : all
              ? "Each column is a week. Point at a day to see it."
              : "Finish a session and today’s square fills in."}
        </span>
        <span className="heatmap-key" aria-hidden="true">
          Less
          {[0, 1, 2, 3, 4].map((level) => (
            <i key={level} data-level={level} />
          ))}
          More
        </span>
      </p>
    </section>
  );
}
