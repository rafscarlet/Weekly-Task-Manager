import { Component, Input, Output, EventEmitter, inject, signal, effect, ViewChild, ElementRef, computed} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAX_SUBTASKS, Reminder, Subtask, TaskCard, Unit } from '../../types/all-types';
import { TasksService } from '../../services/tasks.service';
import { TagService } from '../../services/tag.service';
import { FormsModule } from '@angular/forms';
import { ToastService } from '../../services/toast.service';
import { DEFAULT_REMINDER, NotificationService, UNIT_LABELS } from '../../services/notification.service';
import { DateService } from '../../services/date.service';
import { LinkifyPipe } from '../../helpers/linkify.pipe';
import { SubtaskProgressPipe } from '../../helpers/subtask-progress.pipe';
import { toWebUrl } from '../../helpers/url.helper';
import { DeadlineLabel, deadlineLabel } from '../../helpers/deadline.helper';

@Component({
  selector: 'app-task-dialog',
  imports: [CommonModule, FormsModule, LinkifyPipe, SubtaskProgressPipe],
  templateUrl: './task-dialog.html',
})
export class TaskDialog {
  @Input() task!: TaskCard;
  @Input() action: 'view' | 'edit' | 'create' = 'view';
  @Input() notificationOpened: boolean = false;

  @Output() closed = new EventEmitter<void>();

  @ViewChild('title')
  titleInput!: ElementRef<HTMLInputElement>;

  highlightTitle = signal(false);
  meetingLinkTouched = signal(false);
  protected readonly meetingLinkError = computed(() =>
    this.meetingLinkTouched() && toWebUrl(this.editableTask()?.meetingLink) === null
  );
  unitLabels = UNIT_LABELS;

  private tasksService: TasksService = inject(TasksService);
  private tagService: TagService = inject(TagService);
  private toastService: ToastService = inject(ToastService);
  private dateService: DateService = inject(DateService);
  protected readonly notificationService = inject(NotificationService);

  protected readonly today = this.dateService.currentDate;

  protected originalTask : TaskCard | null = null; 
  protected editableTask = signal<TaskCard | null>(null);

  protected readonly tasks = this.tasksService.tasks;
  protected readonly tags = this.tagService.tags;

  selectedTag = computed(() => this.tags().find(tag => tag.id === this.editableTask()?.tagId));

  protected readonly maxSubtasks = MAX_SUBTASKS;

  private readonly taskId = signal<number | null>(null);
  protected readonly deadlineView = computed<DeadlineLabel | null>(() =>
    deadlineLabel(this.liveTask(), this.today())
  );

  protected readonly liveTask = computed(() =>
    this.tasks().find(candidate => candidate.id === this.taskId()) ?? this.task
  );

  ngOnChanges(): void {
    this.highlightTitle.set(false);
    this.meetingLinkTouched.set(false);
    this.taskId.set(this.task?.id ?? null);

    if (this.action === 'edit' || this.action === 'create') {
      this.originalTask = structuredClone(this.task);
      this.editableTask.set(structuredClone(this.task));
      return;
    }

    this.originalTask = null;
    this.editableTask.set(null);
  }

  ngAfterViewInit() {
    if ((this.action === 'edit' || this.action === 'create') && this.titleInput) {
      this.titleInput.nativeElement.focus();
    }
  }

  isOverdue(task: TaskCard | null, date: string): boolean {
    if (!task) {
      return false;
    }
    return task.deadline && !task.completed? 
      date >= task.deadline 
    : false;
  }

  addReminder(): void {
    const editable = this.editableTask();
    if (!editable) {
      return;
    }
    const newId = (editable.reminderTimes?.reduce((max, reminder) => Math.max(max, reminder.id), -1) ?? -1) + 1 ; 
    const reminder: Reminder = { 
      id: newId, 
      value: DEFAULT_REMINDER.value, 
      unit: DEFAULT_REMINDER.unit };
    this.updateTaskField('reminderTimes', [...(editable.reminderTimes || []), reminder]);
  }

  updateReminderUnit(id: number, unit:Unit): void {
    const editable = this.editableTask();

    if(!editable){
      return; 
    }

    const reminderTimes: Reminder[] = editable.reminderTimes?.map(reminder => 
      reminder.id === id? { ...reminder, unit } : reminder)?? [];
      this.updateTaskField('reminderTimes', reminderTimes);
  }

  updateReminderValue(id: number, value: number): void {
    if (Number.isNaN(value)) {
      return;
    }

    const editable = this.editableTask();

    if (!editable) {
      return;
    }

    const reminderTimes: Reminder[] =
      editable.reminderTimes?.map(reminder =>
        reminder.id === id
          ? { ...reminder, value }
          : reminder
      ) ?? [];

    this.updateTaskField('reminderTimes', reminderTimes);
  }

  removeReminder(reminderId: number): void {
    const editable = this.editableTask();
    if (!editable || !editable.reminderTimes) {
      return;
    }
    const updatedReminders = editable.reminderTimes.filter(reminder => reminder.id !== reminderId);
    this.updateTaskField('reminderTimes', updatedReminders);
  }

  protected addSubtask(): void {
    const subtasks = this.editableTask()?.subtasks ?? [];
    if (subtasks.length >= MAX_SUBTASKS) return;

    const id = subtasks.reduce((max, subtask) => Math.max(max, subtask.id), -1) + 1;
    this.updateTaskField('subtasks', [...subtasks, { id, title: '', completed: false }]);

    setTimeout(() => document.getElementById(`subtask-${id}`)?.focus());
  }

  protected updateSubtask(id: number, changes: Partial<Omit<Subtask, 'id'>>): void {
    const subtasks = this.editableTask()?.subtasks ?? [];
    this.updateTaskField('subtasks', subtasks.map(subtask =>
      subtask.id === id ? { ...subtask, ...changes } : subtask
    ));
  }

  protected removeSubtask(id: number): void {
    const subtasks = this.editableTask()?.subtasks ?? [];
    this.updateTaskField('subtasks', subtasks.filter(subtask => subtask.id !== id));
  }

  protected onSubtaskEnter(event: Event): void {
    event.preventDefault();
    this.addSubtask();
  }

  protected toggleViewSubtask(subtaskId: number): void {
    this.tasksService.toggleSubtask(this.task.id, subtaskId);
  }

  protected updateTaskField<K extends keyof TaskCard>(field: K, value: TaskCard[K]): void {
    this.editableTask.update( task => 
      task ? {
        ...task, 
        [field]: value
      }: null
    );
  }

  saveForm(event: Event): void {
    event.preventDefault();
    event.stopPropagation();

    const editable = this.editableTask();

    if (!editable){
      return; 
    }

    const title = editable.title.trim().slice(0, 100);
    const description = editable.description.trim().slice(0, 1000);

    if (!title) {
      this.titleInput.nativeElement.focus();
      this.highlightTitle.set(true);
      return;
    }

    const reminders = editable.reminderTimes ?? [];
    const distinctReminders = Array.from(
      new Map(
        reminders.map(reminder => [
          `${reminder.value}-${reminder.unit}`,
          reminder
        ])
      ).values()
    );

    const subtasks = (editable.subtasks ?? [])
      .map(subtask => ({ ...subtask, title: subtask.title.trim().slice(0, 500) }))
      .filter(subtask => subtask.title)
      .slice(0, MAX_SUBTASKS);

    const completed = subtasks.length
      ? subtasks.every(subtask => subtask.completed)
      : editable.completed;

    const completedAt = completed && editable.deadline
      ? this.clampCompletedAt(editable.completedAt ?? this.today(), editable.date)
      : undefined;

    const meetingLink = toWebUrl(editable.meetingLink);
    if (meetingLink === null) {
      this.meetingLinkTouched.set(true);
      document.getElementById('meeting-link')?.focus();
      return;
    }

    const taskToSave = {
      ...editable,
      completed,
      title,
      description,
      completedAt,
      meetingLink,
      reminderTimes: distinctReminders,
      subtasks: subtasks.length ? subtasks : undefined,
    }

    if (this.action === 'create') {
      this.tasksService.addTask(taskToSave);
    } else {
      this.tasksService.updateTask(this.task.id, taskToSave);
    }
    this.clearEdit();
  }

  protected clearEdit(): void {
    this.resetEditorState();
    this.closed.emit();
  }

  private resetEditorState(): void {
    this.originalTask = null;
    this.editableTask.set(null);
    this.highlightTitle.set(false);
    this.meetingLinkTouched.set(false);
  }

  protected setDeadline(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.editableTask.update(task => task? {...task ,deadline: input.value || undefined }: null);
  }

  protected setDate(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.value) {
      input.value = this.editableTask()?.date ?? '';
      return;
    }
    this.updateTaskField('date', input.value);
  }

  protected setCompletedAt(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.value) {
      input.value = this.editableTask()?.completedAt ?? '';
      return;
    }
    this.updateTaskField('completedAt', input.value);
  }

  private clampCompletedAt(completedAt: string, startDate: string): string {
    const today = this.today();
    if (completedAt > today) return today;
    if (completedAt < startDate) return startDate;
    return completedAt;
  }

  protected setMeetingLink(value: string): void {
    this.updateTaskField('meetingLink', value || undefined);
  }

  protected openMeetingLink(): void {
    const url = toWebUrl(this.liveTask().meetingLink);
    if (url) window.location.href = url;
  }

  clearTime(): void {
    this.editableTask.update(task => task? {...task ,time: undefined }: null);
  }

  protected updateTag(tagId: string | null | undefined): void {
    const selectedTagId = tagId && tagId !== 'none' ? tagId : undefined;
    this.editableTask.update(task => task ? {
      ...task,
      tagId: selectedTagId,
      tag: selectedTagId
        ? this.tags().find(tag => tag.id === selectedTagId) ?? undefined
        : undefined
    } : null);
  }

  editTask(): void {
    this.action = 'edit';
    this.originalTask = structuredClone(this.task);
    this.editableTask.set(structuredClone(this.task));
  }

  hasUnsavedChanges(): boolean {
    const editable = this.editableTask();
    const original = this.originalTask;

    if (!editable || !original) {
      return false;
    }

    return (
      editable.title !== original.title ||
      editable.description !== original.description ||
      editable.date !== original.date ||
      editable.time !== original.time ||
      editable.deadline !== original.deadline ||
      editable.tagId !== original.tagId ||
      editable.completed !== original.completed ||
      editable.completedAt !== original.completedAt ||
      editable.reminderEnabled !== original.reminderEnabled ||
      JSON.stringify(editable.reminderTimes) !== JSON.stringify(original.reminderTimes) ||
      JSON.stringify(editable.subtasks ?? []) !== JSON.stringify(original.subtasks ?? []) ||
      (editable.meetingLink ?? '') !== (original.meetingLink ?? '')
    );
  }

  close(): void {
    if (this.hasUnsavedChanges()) {
      this.toastService.showError('Careful! You have unsaved changes.');
      return;
    }
    this.closed.emit();
  }
}
