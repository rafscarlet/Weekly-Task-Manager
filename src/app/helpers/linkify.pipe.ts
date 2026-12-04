import { Pipe, PipeTransform } from '@angular/core';
import { linkify, TextSegment } from './linkify.helper';

@Pipe({ name: 'linkify', standalone: true })
export class LinkifyPipe implements PipeTransform {
  transform(value: string | null | undefined): TextSegment[] {
    return linkify(value);
  }
}
