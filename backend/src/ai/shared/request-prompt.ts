/**
 * A feature's system prompt, with its request rules only when the organizer asked for something,
 * and its "only what was asked" rules (`aiRun.onlyRequest`) on top of those when the feature has
 * them. The version says which variant ran, so evals and usage rows can tell them apart.
 */
export const requestPrompt =
  (promptVersion: string, system: string, requestRules: string, onlyRequestRules?: string) =>
  (hasRequest: boolean, onlyRequest = false) => {
    if (!hasRequest) return { promptVersion, system };
    if (onlyRequest && onlyRequestRules) {
      return {
        promptVersion: `${promptVersion}+only`,
        system: system + requestRules + onlyRequestRules,
      };
    }
    return { promptVersion: `${promptVersion}+request`, system: system + requestRules };
  };
