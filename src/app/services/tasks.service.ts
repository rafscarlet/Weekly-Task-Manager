import { effect, inject, Injectable, signal } from '@angular/core';
import { TagCategory, Task, TaskCard } from '../types/all-types';
import { ToastService } from './toast.service';
import { TagService } from './tag.service';
import { DateService } from './date.service';


type ElectronTasksApi = {
  loadTasks: () => Promise<Task[] | null>;
  saveTasks: (tasks: Task[]) => void;
};

declare global {
  interface Window {
    electronTasks?: ElectronTasksApi;
  }
}

@Injectable({
  providedIn: 'root',
})
export class TasksService {
  private toastService = inject(ToastService);
  private tagService = inject(TagService);
  private dateService = inject(DateService);
  private readonly _tasks = signal<TaskCard[]>([]);

  readonly ready: Promise<void>;

  constructor() {
    this.ready = this.fetchTasks();
    
    effect(() => {
      const tags = this.tagService.tags();

      this._tasks.update(tasks =>
        tasks.map(task => ({
          ...task,
          tag: tags.find(tag => tag.id === task.tagId)
        }))
      );
    });

  }

  get tasks() {
    return this._tasks;
  }

  async fetchTasks() {
    try {
      const electronTasks = await window.electronTasks?.loadTasks();

      if (electronTasks) {
        this._tasks.set(
          this.normalizeTasks(electronTasks).map(task =>
            this.enrichTask(task)
          )
        );
      }
    } catch (error) {
      throw error;
    }
  }

  private enrichTask(task: TaskCard): TaskCard {
    return {
      ...task,
      tag: this.tagService.tags().find(tag => tag.id === task.tagId),
      formattedReminders: task.reminderTimes?.map(reminder =>
        this.dateService.calculateReminderTime(task.date, task.time, reminder)
      ) ?? []
    };
  }

  private normalizeTasks(tasks: Task[]): Task[] {
    const usedIds = new Set<number>();
    let nextId = tasks.reduce((max, task) => {
      const id = Number(task.id);
      return Number.isSafeInteger(id) && id >= 0 ? Math.max(max, id + 1) : max;
    }, 1);

    return tasks.map(task => {
      const parsedId = Number(task.id);
      let id = parsedId;

      if (!Number.isSafeInteger(id) || id < 0 || usedIds.has(id)) {
        while (usedIds.has(nextId)) {
          nextId++;
        }
        id = nextId++;
      }

      usedIds.add(id);
      return { ...task, id };
    });
  }

  createTaskId(): number {
    return (
      this._tasks().reduce(
        (max, task) => Math.max(max, task.id),
        0
      ) + 1
    );
  }

  addTask(task: TaskCard): void {
    this.updateTasks(tasks => [
      ...tasks,
      this.enrichTask(task)
    ]);

    this.toastService.showSuccess('Task created!');
  }

  updateTask(id: number, changes: Partial<Omit<TaskCard, 'id'>>, options: { silent?: boolean } = {}): void {
    this.updateTasks(tasks =>
      tasks.map(task =>
        task.id === id
          ? this.applyChanges(task, changes)
          : task
      )
    );

    if (!options.silent) {
      this.toastService.showSuccess('Task updated!');
    }
  }

  updateMany(updates: { id: number; changes: Partial<Omit<TaskCard, 'id'>> }[]): void {
    const byId = new Map(updates.map(update => [update.id, update.changes]));
    this.updateTasks(tasks =>
      tasks.map(task => {
        const changes = byId.get(task.id);
        return changes ? this.applyChanges(task, changes) : task;
      })
    );
  }

  private applyChanges(task: TaskCard, changes: Partial<Omit<TaskCard, 'id'>>): TaskCard {
    const next = { ...task, ...changes };
    if ('date' in changes && changes.date !== task.date && !('order' in changes)) {
      next.order = undefined;
    }
    return this.enrichTask(next);
  }

  deleteTask(id: number): void {
    this.updateTasks(tasks => tasks.filter(task => task.id !== id));
  }

  setCompleted(id: number, completed: boolean, date: string = this.dateService.currentDate()): void {
    const task = this._tasks().find(candidate => candidate.id === id);
    if (!task) return;

    this.updateTask(id, {
      completed,
      completedAt: completed && task.deadline ? date : undefined,
    });
  }

  toggleSubtask(taskId: number, subtaskId: number): void {
    const task = this._tasks().find(candidate => candidate.id === taskId);
    if (!task?.subtasks) return;

    const subtasks = task.subtasks.map(subtask =>
      subtask.id === subtaskId ? { ...subtask, completed: !subtask.completed } : subtask
    );

    this.updateTask(taskId, { subtasks }, { silent: true });
    const allDone = (task?: Task) =>
      !!task?.subtasks?.length && task.subtasks.every(subtask => subtask.completed);

    this.setCompleted(task.id, allDone({...task, subtasks}));
  }

  private updateTasks(updater: (tasks: TaskCard[]) => TaskCard[]): void {
    const previousTasks = this._tasks();
    const nextTasks = updater(previousTasks);

    try {
      this._tasks.set(nextTasks);
      window.electronTasks?.saveTasks(
        nextTasks.map(task => this.toStoredTask(task))
      );
    } catch (error) {
      this._tasks.set(previousTasks);
      console.error('Failed to save tasks:', error);
      this.toastService.showError('Could not save task.');
    }
  }

  // Helper to convert TaskCard to Task for storage
  private toStoredTask(task: TaskCard): Task {
    const tag = task.tagId
      ? this.tagService.tags().find(candidate => candidate.id === task.tagId)
      : undefined;

    return {
      id: task.id,
      title: task.title,
      description: task.description,
      date: task.date,
      time: task.time,
      completed: task.completed,
      completedAt: task.completedAt,
      subtasks: task.subtasks,
      meetingLink: task.meetingLink,
      order: task.order,
      reminderEnabled: task.reminderEnabled,
      reminderTimes: task.reminderTimes,
      deadline: task.deadline,
      tagId: tag ? tag.id : undefined,
    };
  }

}
