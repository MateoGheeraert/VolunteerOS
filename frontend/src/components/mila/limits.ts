import { zAskMila, zAskMilaChat } from '@/api/generated/zod.gen';

/** The longest instruction the organizer can give Mila with a request. */
export const MILA_INSTRUCTION_MAX = zAskMila.shape.instruction.unwrap().maxLength ?? undefined;

/** The longest question the organizer can ask Mila in her chat. */
export const MILA_QUESTION_MAX = zAskMilaChat.shape.question.maxLength ?? undefined;
