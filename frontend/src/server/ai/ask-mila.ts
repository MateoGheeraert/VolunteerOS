import { msg } from '@/i18n/keys';

/**
 * Metadata for every action that asks Mila something: a 409 says why she can't (backend
 * `AiRefusal`, and the Promotie guards). An archived event is handled by the action client.
 */
export const asksMila = {
  conflictMessages: [
    { prefix: 'run_busy: ', message: msg('mila.common.refused.run_busy') },
    { prefix: 'unavailable: ', message: msg('mila.common.refused.unavailable') },
    { prefix: 'cap_reached: ', message: msg('mila.common.failure.cap_reached') },
    { prefix: 'promotion: audience', message: msg('mila.promotion.blockedError') },
    { prefix: 'promotion: disabled', message: msg('mila.promotion.disabledError') },
  ],
};
