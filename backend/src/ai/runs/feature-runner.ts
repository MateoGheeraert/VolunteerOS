import type { Transaction } from '../../db/database.js';
import type { AiFeature, AiRunRow, EventRow } from '../../db/schema/index.js';
import type { StructuredPrompt } from '../generate-structured.js';
import type { RunRequest } from './ai-runs.service.js';

/** Features the organizer waits for: no job, see AiRunsService.inline. */
export type InlineFeature = 'task_drafting' | 'rule_drafting';
/** Features a background job carries out, each with a FeatureRunner. The chat is no run at all. */
export type QueuedFeature = Exclude<AiFeature, InlineFeature | 'mila_chat'>;

export interface RunContext {
  run: AiRunRow;
  /** The event when the run started; in `persist`, as it is now. */
  event: EventRow;
  previousEdition: EventRow | undefined;
  /** Brussels calendar day. */
  today: string;
  /** Whose the saved rows are. */
  owner: { organizationId: string; eventId: string; runId: string };
}

/** Makes the run's model call, booked on the run. */
export type Ask = <T>(request: StructuredPrompt<T> & { promptVersion: string }) => Promise<T>;

/**
 * One queued feature: read what it needs, ask the model (once, a few areas at most), save the result. AiRunExecutor does
 * the rest (the event, the transaction, telling the open pages). Building the prompt and turning
 * the model's output into rows are pure functions next to the runner, so other callers (a chat
 * tool) can use them too.
 */
export interface FeatureRunner<Loaded = unknown, Output = unknown> {
  /** Reads what the prompt needs. Throws RunNotPossibleError when the run can't be done. */
  load(context: RunContext): Promise<Loaded>;
  /** The run's model call; the document review makes one per area, side by side. */
  generate(ask: Ask, loaded: Loaded, context: RunContext): Promise<Output>;
  /**
   * Saves the result, planned against the event as it is now: the organizer may have changed it
   * during the call. Returns what was left out and why, kept on the run (`aiRun.dropped`).
   */
  persist(
    tx: Transaction,
    context: RunContext,
    loaded: Loaded,
    output: Output,
  ): Promise<readonly { title: string; reason: string }[]>;
  /**
   * Whether Mila has to look again, because something she should have known came in during the
   * call: why, and for whom. Asked right after `persist`.
   */
  lookAgain?(
    tx: Transaction,
    context: RunContext,
  ): Promise<Pick<RunRequest, 'trigger' | 'requestedByUserId'> | null>;
}
