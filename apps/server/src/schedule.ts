export function computeNextRunAt(
  input: { mode: string; intervalSeconds: number | null; dailyAtUtc: string | null },
  from: Date,
): Date {
  if (input.mode === "interval") {
    const seconds = input.intervalSeconds ?? 60;
    return new Date(from.getTime() + seconds * 1000);
  }

  const stamp = input.dailyAtUtc ?? "00:00";
  const [hours, minutes] = stamp.split(":").map(Number);
  const next = new Date(Date.UTC(
    from.getUTCFullYear(),
    from.getUTCMonth(),
    from.getUTCDate(),
    hours ?? 0,
    minutes ?? 0,
    0,
    0,
  ));
  if (next.getTime() <= from.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

export function scheduleIdempotencyKey(workflowId: string, dueAt: Date): string {
  return `schedule:${workflowId}:${dueAt.toISOString()}`;
}
