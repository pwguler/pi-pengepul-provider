import { expect, test } from "bun:test"
import { Type } from "typebox"
import { modelsFromApiResponse, toPengepulModels } from "../extensions/models.ts"
import { createPengepulProvider } from "../extensions/provider.ts"

test("Codex streams tools, reasoning and cache usage on the relay's Responses endpoint", async () => {
  const provider = createPengepulProvider({ env: {} })
  const [model] = toPengepulModels(
    modelsFromApiResponse({
      object: "list",
      data: [{ id: "codex/gpt-6.3-astra", reasoning: true }],
    }),
    "http://127.0.0.1:8317/v1",
  )
  if (!model) throw Error("missing Codex entry")
  const item = {
    type: "function_call",
    id: "fc_1",
    call_id: "call_1",
    name: "lookup",
    arguments: "{}",
  }
  const reasoning = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "opaque" }
  const response = {
    id: "resp_1",
    status: "completed",
    output: [reasoning, item],
    usage: {
      input_tokens: 100,
      input_tokens_details: { cached_tokens: 80 },
      output_tokens: 4,
      total_tokens: 104,
    },
  }
  const events = [
    { type: "response.created", response: { id: "resp_1", status: "in_progress" } },
    { type: "response.output_item.done", output_index: 0, item: reasoning },
    { type: "response.output_item.done", output_index: 1, item },
    { type: "response.completed", response },
  ]
  const requests: Request[] = []
  const capture = async (url: string | Request | URL, init?: RequestInit) => {
    requests.push(url instanceof Request ? new Request(url, init) : new Request(String(url), init))
    return new Response(events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""), {
      headers: { "content-type": "text/event-stream" },
    })
  }
  const context = {
    systemPrompt: "fixture",
    tools: [{ name: "lookup", description: "test", parameters: Type.Object({}) }],
    messages: [{ role: "user" as const, content: "look up", timestamp: 1 }],
  }
  const options = {
    apiKey: "sk-test",
    sessionId: "session-a",
    reasoning: "high" as const,
    cacheRetention: "long" as const,
    fetch: capture as typeof fetch,
  }
  const output = await provider.streamSimple(model, context, options).result()
  expect(output.errorMessage).toBeUndefined()
  expect(output.stopReason).toBe("toolUse")
  expect(output.usage.cacheRead).toBe(80)
  expect(output.usage.input).toBe(20)
  expect(requests[0]?.url).toBe("http://127.0.0.1:8317/v1/responses")
  expect(requests[0]?.headers.get("x-session-id")).toBe("session-a")
  expect(requests[0]?.headers.get("authorization")).toBe("Bearer sk-test")
  const body = JSON.parse(await requests[0]!.text())
  expect(body).toMatchObject({
    store: false,
    stream: true,
    prompt_cache_key: "session-a",
    include: ["reasoning.encrypted_content"],
    reasoning: { effort: "high" },
    parallel_tool_calls: true,
    tool_choice: "auto",
    text: { verbosity: "low" },
  })
  expect(body.prompt_cache_retention).toBeUndefined()
  expect(body.max_output_tokens).toBe(model.maxTokens)
  await provider
    .stream(
      model,
      {
        ...context,
        messages: [
          ...context.messages,
          output,
          {
            role: "toolResult",
            toolCallId: "call_1|fc_1",
            toolName: "lookup",
            content: [{ type: "text", text: "done" }],
            isError: false,
            timestamp: 2,
          },
        ],
      },
      options,
    )
    .result()
  const next = JSON.parse(await requests[1]!.text())
  expect(next.input).toContainEqual(
    expect.objectContaining({ type: "reasoning", encrypted_content: "opaque" }),
  )
  expect(next.input).toContainEqual(
    expect.objectContaining({ type: "function_call", call_id: "call_1" }),
  )
  expect(next.input).toContainEqual(
    expect.objectContaining({ type: "function_call_output", call_id: "call_1" }),
  )
})
