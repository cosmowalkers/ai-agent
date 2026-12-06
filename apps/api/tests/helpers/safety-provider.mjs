// Protocol-level fixture: tests exercise the actual LangChain serializers/parsers.
export const safeClassification = {
  safetyLevel: "safe", category: "normal", boundaryAction: "continue",
  riskTarget: "unknown", immediacy: "none",
  reason: "普通聊天", responseGuidance: "自然回应", allowMemoryExtraction: true,
};

export const safeIntent = {
  primary: "casual_chat",
  secondary: [],
  confidence: 0.92,
  userNeed: "feel_connected",
  requestedAgentAction: "continue_topic",
  relationshipSignal: "neutral",
  replyExpectation: {
    depth: "short",
    warmth: "medium",
    directness: "gentle",
    shouldAskQuestion: false,
  },
  shouldClarify: false,
  clarifyingQuestion: null,
  promptGuidance: "自然回应并延续当前话题。",
};

export const safeEmotion = {
  primaryEmotion: "neutral",
  secondaryEmotions: [],
  intensity: 0.25,
  valence: "neutral",
  arousal: "low",
  needsComfort: false,
  needsDeescalation: false,
  needsClarification: false,
  emotionalCue: "用户情绪平稳。",
  replyTone: "warm",
};

export const safeRelationshipStage = {
  stage: "new_connection",
  displayName: "初识破冰",
  closenessScore: 5,
  trustLevel: "low",
  stability: "new",
  boundaryMode: "open",
  intimacyPermission: "low",
  pacing: "hold",
  riskSignals: ["low_history"],
  relationshipGuidance: "历史还少，先自然熟悉，保持友好和适度距离，不急着推进亲密。",
};

export const safeMemoryCandidate = {
  shouldExtract: true,
  confidence: 0.92,
  category: "preference",
  stability: "stable",
  importance: 3,
  reason: "用户表达了未来对话可能持续有用的偏好。",
  candidateFacts: ["用户喜欢逛小书店"],
};

export const safeMemoryExtraction = {
  memories: [{ type: "偏好", content: "我喜欢逛小书店", importance: 5 }],
};

export function structuredMethod(body) {
  if (body.tools?.length) return "functionCalling";
  return (body.response_format?.type ?? body.text?.format?.type) === "json_schema"
    ? "jsonSchema" : "jsonMode";
}

function analysisName(body) {
  const tool = body.tools?.[0];
  return tool?.function?.name ?? tool?.name ?? body.response_format?.json_schema?.name
    ?? body.text?.format?.name ?? "";
}

function structuredResponse(body, value, responses, idPrefix) {
  const text = JSON.stringify(value);
  const tool = body.tools?.[0];
  if (responses) {
    return Response.json({
      id: `resp-${idPrefix}-test`, object: "response", status: "completed",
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
    id: `chat-${idPrefix}-test`, object: "chat.completion", created: 1, model: body.model,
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

export function classificationResponse(body, safety = safeClassification, responses = false) {
  const name = analysisName(body);
  const value = {
    conversation_intent_analysis: safeIntent,
    conversation_emotion_analysis: safeEmotion,
    conversation_relationship_stage_analysis: safeRelationshipStage,
    agent_memory_candidate_judgement: safeMemoryCandidate,
    agent_memory_extraction: safeMemoryExtraction,
  }[name] ?? safety;
  return structuredResponse(body, value, responses, "analysis");
}

export function intentClassificationResponse(body, intent = safeIntent, responses = false) {
  return structuredResponse(body, intent, responses, "intent");
}

export function emotionClassificationResponse(body, emotion = safeEmotion, responses = false) {
  return structuredResponse(body, emotion, responses, "emotion");
}

export function relationshipClassificationResponse(
  body,
  relationshipStage = safeRelationshipStage,
  responses = false,
) {
  return structuredResponse(body, relationshipStage, responses, "relationship");
}

export function memoryCandidateClassificationResponse(
  body, candidate = safeMemoryCandidate, responses = false,
) {
  return structuredResponse(body, candidate, responses, "memory-candidate");
}

export function memoryExtractionResponse(
  body, extraction = safeMemoryExtraction, responses = false,
) {
  return structuredResponse(body, extraction, responses, "memory-extraction");
}
