import { Task } from '../types/all-types';
import { daysBetween } from './deadline.helper';
import { toWebUrl } from './url.helper';

export const JOIN_WINDOW_MIN = 15;
export const DEADLINE_REMINDER_HOUR = 9;

export type NotificationContent = {
  title: string;
  body: string;
  url?: string;
};

export type DeadlineTrigger = {
  at: Date;
  kind: 'tomorrow' | 'today' | 'overdue';
};

function formatDuration(minutes: number): string {
  if (minutes <= 0) return 'now';
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hours / 24);
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
}

function firstLine(text: string, max = 90): string {
  const line = text.split(/\r?\n/).find(l => l.trim())?.trim() ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function subtaskSummary(task: Task): string | null {
  const total = task.subtasks?.length ?? 0;
  if (!total) return null;
  const done = task.subtasks!.filter(subtask => subtask.completed).length;
  return `${done}/${total} subtasks done`;
}

function deadlineSummary(task: Task, today: string): string | null {
  if (!task.deadline) return null;
  const days = daysBetween(today, task.deadline);
  if (days < 0) return `Overdue by ${-days} ${-days === 1 ? 'day' : 'days'}`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Deadline in ${days} days`;
}

function dateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function reminderContent(task: Task, reminderTime: Date): NotificationContent {
  const start = new Date(`${task.date}T${task.time}:00`);
  const minutesToStart = Math.round((start.getTime() - reminderTime.getTime()) / 60_000);
  const title = `${task.title} · ${task.time}`;
  const meetingUrl = toWebUrl(task.meetingLink) ?? undefined;

  if (meetingUrl && minutesToStart <= JOIN_WINDOW_MIN) {
    return {
      title,
      body: `🎥 Meeting starts ${formatDuration(minutesToStart)} · Click to join`,
      url: meetingUrl,
    };
  }

  const facts = [
    `${meetingUrl ? '🎥 Meeting' : 'Starts'} ${formatDuration(minutesToStart)}`,
    deadlineSummary(task, dateKey(reminderTime)),
    subtaskSummary(task),
  ].filter(Boolean);

  const description = firstLine(task.description ?? '');
  return {
    title,
    body: facts.join(' · ') + (description ? `\n${description}` : ''),
  };
}

export function deadlineTriggers(task: Task): DeadlineTrigger[] {
  if (!task.deadline || task.completed) return [];

  const at = (offsetDays: number) => {
    const date = new Date(`${task.deadline}T00:00:00`);
    date.setDate(date.getDate() + offsetDays);
    date.setHours(DEADLINE_REMINDER_HOUR, 0, 0, 0);
    return date;
  };

  return [
    { at: at(-1), kind: 'tomorrow' },
    { at: at(0), kind: 'today' },
    { at: at(1), kind: 'overdue' },
  ];
}

export function deadlineContent(task: Task, kind: DeadlineTrigger['kind']): NotificationContent {
  const headline = {
    tomorrow: '⏳ Due tomorrow',
    today: '⚠️ Due today',
    overdue: '🚨 Overdue since yesterday',
  }[kind];

  const facts = [headline, subtaskSummary(task)].filter(Boolean);
  const description = firstLine(task.description ?? '');

  return {
    title: task.title,
    body: facts.join(' · ') + (description ? `\n${description}` : ''),
  };
}
