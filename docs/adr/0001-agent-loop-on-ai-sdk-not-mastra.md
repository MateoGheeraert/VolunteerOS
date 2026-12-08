# Mila's agent loop runs on the AI SDK inside Nest, not on Mastra

Mila's chat agent needs a tool loop, memory and later RAG, which is what agent frameworks such as Mastra offer. We decided (8 December 2026) to build the loop with the Vercel AI SDK's own tool calling inside our Nest `ai` module instead, without the spike card 143 had planned. The hard parts are ours anyway (grounded context, organization scoping, proposals the organizer accepts, evals, cost control), and Mastra would bring its own tables outside Drizzle, a second job system next to pg-boss, its own auth and frequent breaking releases. Conversations, memory and RAG are stored with Drizzle in our Postgres (pgvector on Neon).

## Consequences

- Things a framework gives for free are ours to build: conversation storage, the step limit, tracing each tool call, and memory.
- The provider stays behind the AI SDK, so OpenAI and Anthropic can be switched (`AI_PROVIDER`) without touching the features.
