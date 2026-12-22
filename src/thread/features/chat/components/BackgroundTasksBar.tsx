import { useEffect, useState, type ReactElement } from "react";
import { backgroundTaskAge, backgroundTaskTypeLabel, type AgentBackgroundTask } from "../../../shared/models.js";
import { Button } from "../../../components/ui/button.js";

type BackgroundTasksBarProps = {
  tasks: AgentBackgroundTask[] | undefined;
  onStop: (taskIds?: string[]) => Promise<void>;
};

const AGE_REFRESH_MS = 30_000;

export function BackgroundTasksBar({ tasks, onStop }: BackgroundTasksBarProps): ReactElement | null {
  const [now, setNow] = useState(() => Date.now());
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const count = tasks?.length ?? 0;

  useEffect(() => {
    if (count === 0) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), AGE_REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [count]);

  if (!tasks || count === 0) {
    return null;
  }

  const stop = (taskIds: string[]): void => {
    setStopping((current) => new Set([...current, ...taskIds]));
    void onStop(taskIds).catch(() => {
      setStopping((current) => new Set([...current].filter((id) => !taskIds.includes(id))));
    });
  };

  return (
    <div className="background-tasks-wrap" data-testid="background-tasks">
      <section className="background-tasks-shell" aria-label="Background tasks">
        <div className="background-tasks-header">
          <span className="background-tasks-title">
            {count === 1 ? "1 background task running" : `${count} background tasks running`}
          </span>
          {count > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="compact"
              onClick={() => stop(tasks.map((task) => task.id))}
              disabled={tasks.every((task) => stopping.has(task.id))}
            >
              Stop all
            </Button>
          ) : null}
        </div>
        <ul className="background-tasks-list">
          {tasks.map((task) => (
            <li className="background-tasks-row" key={`${task.sessionId}:${task.id}`}>
              <span className="background-tasks-type">{backgroundTaskTypeLabel(task.type)}</span>
              <span className="background-tasks-description" title={task.description}>{task.description}</span>
              <span className="background-tasks-age">{backgroundTaskAge(task, now)}</span>
              <Button
                type="button"
                variant="ghost"
                size="compact"
                onClick={() => stop([task.id])}
                disabled={stopping.has(task.id)}
                aria-label={`Stop background task: ${task.description}`}
              >
                {stopping.has(task.id) ? "Stopping…" : "Stop"}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
