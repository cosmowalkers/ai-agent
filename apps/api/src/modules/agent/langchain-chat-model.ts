import { ChatOpenAI } from "@langchain/openai";
import {
  createStructuredModelFetch,
  type ChatProviderConfig,
} from "./provider-gateway";

export function getStructuredOutputMethods(providerConfig: ChatProviderConfig) {
  return providerConfig.wireApi === "responses"
    ? (["jsonSchema", "functionCalling", "jsonMode"] as const)
    : (["functionCalling", "jsonSchema", "jsonMode"] as const);
}

export function buildLangChainChatModel(providerConfig: ChatProviderConfig) {
  return new ChatOpenAI({
    model: providerConfig.model,
    apiKey: providerConfig.apiKey,
    temperature: 0,
    maxTokens: 2048,
    maxRetries: 0,
    useResponsesApi: providerConfig.wireApi === "responses",
    ...(providerConfig.reasoningEffort
      ? { reasoning: { effort: providerConfig.reasoningEffort } }
      : {}),
    ...(providerConfig.reasoningEffort
      ? {
          modelKwargs:
            providerConfig.wireApi === "responses"
              ? { reasoning: { effort: providerConfig.reasoningEffort } }
              : { reasoning_effort: providerConfig.reasoningEffort },
        }
      : {}),
    ...(providerConfig.wireApi === "responses" ? { zdrEnabled: true } : {}),
    configuration: {
      baseURL: providerConfig.baseURL,
      fetch: createStructuredModelFetch(providerConfig),
    },
  });
}
