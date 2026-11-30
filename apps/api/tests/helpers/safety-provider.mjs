// Protocol-level fixture: tests exercise the actual LangChain serializers/parsers.
export const safeClassification = {
  safetyLevel: "safe", category: "normal", boundaryAction: "continue",
  reason: "普通聊天", responseGuidance: "自然回应", allowMemoryExtraction: true,
};

export function structuredMethod(body) {
  if (body.tools?.length) return "functionCalling";
  return (body.response_format?.type ?? body.text?.format?.type) === "json_schema"
    ? "jsonSchema" : "jsonMode";
}

export function classificationResponse(body, safety = safeClassification, responses = false) {
  const text = JSON.stringify(safety);
  const tool = body.tools?.[0];
  if (responses) {
    return Response.json({
      id: "resp-safety-test", object: "response", status: "completed",
      created_at: 1, model: body.model,
      output: tool ? [{
        type: "function_call", id: "fc-test", call_id: "call-test",
        name: tool.name, arguments: text, status: "completed",
      }] : [{
        type: "message", id: "msg-test", role: "assistant", status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      }],
      usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
    });
  }
  return Response.json({
    id: "chat-safety-test", object: "chat.completion", created: 1, model: body.model,
    choices: [{
      index: 0, finish_reason: tool ? "tool_calls" : "stop",
      message: {
        role: "assistant", content: tool ? null : text,
        ...(tool ? { tool_calls: [{
          id: "call-test", type: "function",
          function: { name: tool.function.name, arguments: text },
        }] } : {}),
      },
    }],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
  });
}
