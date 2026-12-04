import { inject, Injectable, signal } from "@angular/core";
import { Reminder, ValueLabels } from "../types/all-types";
import { TasksService } from "./tasks.service";
import { ToastService } from "./toast.service";
import { DateService } from "./date.service";
import {
    NotificationContent,
    deadlineContent,
    deadlineTriggers,
    reminderContent,
} from "../helpers/notification-content.helper";

declare global {
  interface Window {
    electronNotificationAPI: {
      showNotification(
        title: string,
        body: string,
        taskId: number,
        url?: string
      ): Promise<void>;

            isNotificationsSupported(): Promise<boolean>;

       setUnreadBadge(
        count: number
      ): Promise<boolean>;

      getNotificationCheckpoint(): Promise<string | null>;
      setNotificationCheckpoint(lastCheckAt: string): void;
      onNotificationClicked(
        callback: (taskId: number) => void): () => void;
    };
  }
}

export const DEFAULT_REMINDER : Reminder = { id: 0, value: 10, unit: 'min' };
export const CHECK_EVERY = 60000; // 1 min
export const UNIT_LABELS : ValueLabels[]= [
    { value: 'min', label: 'Minutes' },
    { value: 'h', label: 'Hours' },
    { value: 'd', label: 'Days' },
    { value: 'w', label: 'Weeks' }
]

@Injectable({providedIn: 'root'})
export class NotificationService {
    private readonly tasksService = inject(TasksService);
    private readonly toastService = inject(ToastService);
    private readonly dateService = inject(DateService);

    private unreadCount = 0;
    private lastCheckAt = new Date(Date.now() - CHECK_EVERY);

    private intervalId?: number;

    readonly clickedTaskId = signal<number | null>(null);
    readonly notificationsSupported = signal<boolean | null>(null);

    constructor() {
        window.electronNotificationAPI?.onNotificationClicked((taskId: number) => {
            this.clickedTaskId.set(taskId);
        });
    }

    get tasks() { 
       return this.tasksService.tasks();
    }

    private async setUnreadBadge(count: number): Promise<void> {
        if (!window.electronNotificationAPI) {
            console.error('electronNotificationAPI is unavailable');
            return;
        }

        try {
            await window.electronNotificationAPI.setUnreadBadge(count);
        } catch (error) {
            console.error('Failed to update unread badge:', error);
        }
    }

    showSystemNotification(title: string, body: string, taskId: number, url?: string): void {
        if (window.electronNotificationAPI) {
            window.electronNotificationAPI.showNotification(title, body, taskId, url);
        } else {
            console.warn('Electron notification API is not available.');
        }
    }

    async start() { 
        if (this.intervalId) {
            return;
        }

        const [checkpoint] = await Promise.all([
            window.electronNotificationAPI?.getNotificationCheckpoint().catch(() => null),
            this.tasksService.ready
        ]);

        if (checkpoint) {
            this.lastCheckAt = new Date(checkpoint);
        }
        
        this.checkReminders(true);
        this.intervalId = window.setInterval(() => {
            this.checkReminders(false);
        }, CHECK_EVERY);
    }

    private checkReminders(isStartupReplay = false): void {
        const now = new Date();
        const isDue = (at: Date | null): at is Date => !!at && at > this.lastCheckAt && at <= now;
        const due: { taskId: number; at: Date; content: NotificationContent }[] = [];

        this.tasks.forEach(task => {
            if (task.completed) {
                return;
            }

            if (task.reminderEnabled && task.reminderTimes) {
                task.reminderTimes.forEach(reminder => {
                    const at = this.dateService.calculateReminderDate(task.date, task.time, reminder);
                    if (isDue(at)) {
                        due.push({ taskId: task.id, at, content: reminderContent(task, at) });
                    }
                });
            }

            deadlineTriggers(task).forEach(trigger => {
                if (isDue(trigger.at)) {
                    due.push({ taskId: task.id, at: trigger.at, content: deadlineContent(task, trigger.kind) });
                }
            });
        });

        due.forEach(({ taskId, at, content }) => {
            if (!isStartupReplay) {
                this.showSystemNotification(content.title, content.body, taskId, content.url);
            }

            this.unreadCount++;

            const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
            const summary = content.body.split('\n')[0];
            this.toastService.showNotification(
                `[${time}] ${content.title}\n${summary}`,
                () => {
                    this.unreadCount = Math.max(0, this.unreadCount - 1);
                    void this.setUnreadBadge(this.unreadCount);
                }
            );
        });

        const notificationsAdded = due.length > 0;

        this.lastCheckAt = now;
        window.electronNotificationAPI?.setNotificationCheckpoint(now.toISOString());

        if (notificationsAdded) {
            void this.setUnreadBadge(this.unreadCount);
        }
    }

    clearClickedTask(): void {
        this.clickedTaskId.set(null);
    }

    async checkNotificationSupport(): Promise<void> {
        const supported = await window.electronNotificationAPI?.isNotificationsSupported();
        this.notificationsSupported.set(supported ?? false);
    }
}