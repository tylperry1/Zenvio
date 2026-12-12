import { Icon } from "@/components/icons";

type Status = "Confirmed" | "Pending" | "Completed";

const week: { day: string; date: string; today?: boolean; events: { time: string; title: string; who: string; status: Status; offset: number }[] }[] = [
  {
    day: "Mon",
    date: "14",
    today: true,
    events: [{ time: "9:00", title: "Team sync", who: "Internal", status: "Confirmed", offset: 34 }],
  },
  {
    day: "Tue",
    date: "15",
    events: [
      { time: "10:30", title: "Discovery call", who: "Alex Morgan", status: "Confirmed", offset: 22 },
      { time: "15:00", title: "Follow-up", who: "Sam Rivera", status: "Pending", offset: 118 },
    ],
  },
  {
    day: "Wed",
    date: "16",
    events: [{ time: "13:00", title: "Project discussion", who: "Avery Collins", status: "Confirmed", offset: 76 }],
  },
  {
    day: "Thu",
    date: "17",
    events: [{ time: "14:00", title: "Check-in", who: "Jamie Davis", status: "Completed", offset: 42 }],
  },
  {
    day: "Fri",
    date: "18",
    events: [{ time: "11:00", title: "Consultation", who: "Guest link", status: "Pending", offset: 96 }],
  },
];

/**
 * The hero product illustration: an HTML/CSS calendar built from the same
 * sample week the workspace demo uses. Sample data only — nothing here is a
 * live appointment or a screenshot.
 */
export function HeroCalendar() {
  return (
    <div className="lp-hero-visual">
      <figure className="lp-cal" aria-label="Illustration: Zenvio calendar for October 14 to 18, sample data">
        <div className="lp-cal-bar">
          <div className="lp-cal-title">
            <span className="lp-cal-eyebrow">Calendar</span>
            <strong>This week</strong>
            <span className="lp-cal-range">October 14 – 18</span>
          </div>
          <div className="lp-cal-tabs" aria-hidden="true">
            <span>Day</span>
            <span className="is-on">Week</span>
            <span>Month</span>
          </div>
          <span className="lp-cal-new" aria-hidden="true">
            <Icon name="plus" size={12} /> New
          </span>
        </div>

        <div className="lp-cal-month">
          <span className="lp-cal-today">Today</span>
          <span>October 2026</span>
          <span className="lp-cal-sample">Sample data</span>
        </div>

        <div className="lp-cal-week">
          {week.map((day) => (
            <div className={`lp-cal-day${day.today ? " is-today" : ""}`} key={day.date}>
              <div className="lp-cal-dayhead">
                <small>{day.day}</small>
                <b>{day.date}</b>
              </div>
              <div className="lp-cal-slots">
                {day.events.map((event) => (
                  <div className={`lp-cal-event is-${event.status.toLowerCase()}`} key={event.title} style={{ top: event.offset }}>
                    <span className="lp-cal-time">{event.time}</span>
                    <strong>{event.title}</strong>
                    <span className="lp-cal-who">{event.who}</span>
                    <span className="lp-cal-status">
                      <i aria-hidden="true" />
                      {event.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

      </figure>

      <div className="lp-client-card">
        <div className="lp-client-head">
          <span className="lp-client-avatar" aria-hidden="true">
            AC
          </span>
          <div>
            <strong>Avery Collins</strong>
            <span>Client record · sample</span>
          </div>
          <span className="lp-client-stage">Consultation complete</span>
        </div>
        <div className="lp-client-next">
          <span>Next step</span>
          <strong>Service agreement</strong>
        </div>
        <span className="lp-client-open">
          Open record <Icon name="arrow" size={13} />
        </span>
      </div>
    </div>
  );
}
