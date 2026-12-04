import { Task } from '../types/all-types';

export function compareTasksInDay(a: Task, b: Task): number {
  if (a.completed !== b.completed) return a.completed ? -1 : 1;

  if (!a.completed) {
    const aHasOrder = a.order != null;
    const bHasOrder = b.order != null;
    if (aHasOrder && bHasOrder && a.order !== b.order) return a.order! - b.order!;
    if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
  }

  if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
  if (!!a.time !== !!b.time) return a.time ? -1 : 1;

  return a.id - b.id;
}

export function insertIntoDay<T extends Task>(
  fullDay: T[],
  moved: T,
  visibleIndex: number,
  isVisible: (task: T) => boolean,
): T[] {
  const rest = fullDay.filter(task => task.id !== moved.id);
  const visible = rest.filter(isVisible);

  const anchor = visible[visibleIndex];
  const insertAt = anchor
    ? rest.indexOf(anchor)
    : visible.length
      ? rest.indexOf(visible[visible.length - 1]) + 1
      : rest.length;

  return [...rest.slice(0, insertAt), moved, ...rest.slice(insertAt)];
}
