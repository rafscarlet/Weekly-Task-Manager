import { Pipe, PipeTransform } from '@angular/core';
import { Subtask } from '../types/all-types';

export type SubtaskProgress = { done: number; total: number; percent: number };

@Pipe({ name: 'subtaskProgress', standalone: true })
export class SubtaskProgressPipe implements PipeTransform {
  transform(subtasks: Subtask[] | null | undefined): SubtaskProgress {
    const total = subtasks?.length ?? 0;
    const done = subtasks?.filter(subtask => subtask.completed).length ?? 0;
    return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
  }
}
