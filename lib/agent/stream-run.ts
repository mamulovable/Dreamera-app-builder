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
  let started = false
  for await (const event of result) {
    // Any stream activity means the model is working, even before the first text token.
    if (!started) {
      started = true
      options?.onDelta?.("")
    }
    if (event.type !== "raw_model_stream_event" || event.data.type !== "output_text_delta") continue
    const delta = event.data.delta
    if (!delta) continue
    raw += delta
    options?.onDelta?.(delta)
  }
  await result.completed
  options?.signal?.throwIfAborted()
  return raw
}
