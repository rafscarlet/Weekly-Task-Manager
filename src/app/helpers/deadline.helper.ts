import { Task } from '../types/all-types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

export function deadlineDisplayDate(task: Task, today: string): string {
  if (task.completed) {
    return task.completedAt ?? task.date;
  }
  return task.date > today ? task.date : today;
}

export type DeadlineLabel = {
  text: string;
  tone: 'danger' | 'warning' | 'muted';
  icon: string;
};

export function deadlineLabel(task: Task, today: string): DeadlineLabel | null {
  if (!task.deadline) return null;

  if (task.completed) {
    const late = !!task.completedAt && task.completedAt > task.deadline;
    return { text: late ? 'Completed late' : 'Deadline met', tone: 'muted', icon: 'task_alt' };
  }

  const days = daysBetween(today, task.deadline);
  const plural = (n: number) => (n === 1 ? 'day' : 'days');

  if (days < 0) {
    return { text: `Overdue by ${-days} ${plural(-days)}`, tone: 'danger', icon: 'warning' };
  }
  if (days === 0) {
    return { text: 'Due today', tone: 'danger', icon: 'warning' };
  }
  return {
    text: `${days} ${plural(days)} left`,
    tone: days <= 2 ? 'warning' : 'muted',
    icon: 'hourglass',
  };
}
