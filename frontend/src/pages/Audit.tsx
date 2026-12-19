import { Clock3 } from "lucide-react";
import { useResource } from "../hooks";
import type { AuditEvent } from "../types";
import { Empty, ErrorNotice, Spinner, Status, time } from "../components/ui";
export default function Audit() {
  const resource = useResource<{ events: AuditEvent[] }>(
    "/audit-logs?limit=100",
    15000,
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">TRANSPARENCY BUILT IN</span>
          <h1>Access history</h1>
          <p>
            See when your records were accessed and which actions were taken.
          </p>
        </div>
        <button className="button secondary" onClick={resource.refresh}>
          Refresh history
        </button>
      </div>
      <ErrorNotice error={resource.error} />
      {resource.loading ? (
        <Spinner />
      ) : !resource.data?.events.length ? (
        <Empty title="No activity yet">
          Access and consent events will appear here.
        </Empty>
      ) : (
        <div className="panel">
          {resource.data.events.map((event) => (
            <div className="audit-row" key={event.id}>
              <span className="timeline-icon">
                <Clock3 size={18} />
              </span>
              <div className="grow">
                <strong>
                  {event.action.toLowerCase().replaceAll("_", " ")}
                </strong>
                <p>
                  {event.actor?.organizationName ??
                    event.actor?.role ??
                    "Anonymous"}{" "}
                  · {time(event.timestamp)}
                </p>
                {event.targetId && (
                  <small>Record {event.targetId.slice(0, 8)}</small>
                )}
              </div>
              <Status value={event.outcome} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
