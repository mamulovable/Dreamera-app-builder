import { run, type Agent, type AgentInputItem } from "@openai/agents"

export type StreamHandlers = {
  signal?: AbortSignal
  onDelta?: (delta: string) => void
}

/**
 * Runs an agent with streaming text output. `onDelta` receives each token so
 * builds can show live progress for work that isn't a screen file.
 */
export async function streamRunText(
  agent: Agent,
  input: string | AgentInputItem[],
  options?: StreamHandlers
) {
  const result = await run(agent, input, { stream: true, signal: options?.signal })
  let raw = ""
  for await (const event of result) {
    if (event.type !== "raw_model_stream_event" || event.data.type !== "output_text_delta") continue
    const delta = event.data.delta
    raw += delta
    options?.onDelta?.(delta)
  }
  await result.completed
  options?.signal?.throwIfAborted()
  return raw
}
