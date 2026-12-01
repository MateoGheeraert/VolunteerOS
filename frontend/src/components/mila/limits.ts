import { zAskMila } from '@/api/generated/zod.gen';

/** The longest instruction the organizer can give Mila with a request. */
export const MILA_INSTRUCTION_MAX = zAskMila.shape.instruction.unwrap().maxLength ?? undefined;
