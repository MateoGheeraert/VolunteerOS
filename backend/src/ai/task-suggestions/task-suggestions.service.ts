import { Injectable } from '@nestjs/common';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import type { AcceptTaskSuggestionsInput } from './task-suggestions.api-schemas.js';

/** Asking Mila what tasks are missing, and taking over her suggestions. */
@Injectable()
export class TaskSuggestionsService {
  constructor(
    private readonly runs: AiRunsService,
    private readonly suggestions: AiSuggestionsService,
    private readonly tasks: TasksService,
  ) {}

  /** `instruction`: what she should take into account; empty, she decides. */
  request(org: OrgContext, access: EventAccess, instruction?: string): Promise<AiRunDto> {
    return this.runs.request(org, access, 'task_suggestions', instruction);
  }

  /** Creates the tasks as edited in the dialog. */
  accept(org: OrgContext, access: EventAccess, input: AcceptTaskSuggestionsInput): Promise<void> {
    return this.suggestions.accept(
      org,
      access,
      'task_suggestion',
      input.items,
      (tx, { task }, { scope }) => this.tasks.createInTransaction(tx, scope, access, task),
    );
  }
}
