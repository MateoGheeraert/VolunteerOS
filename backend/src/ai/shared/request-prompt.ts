/**
 * A feature's system prompt, with its request rules only when the organizer asked for something.
 * The version says which variant ran, so evals and usage rows can tell them apart.
 */
export const requestPrompt =
  (promptVersion: string, system: string, requestRules: string) => (hasRequest: boolean) =>
    hasRequest
      ? { promptVersion: `${promptVersion}+request`, system: system + requestRules }
      : { promptVersion, system };
