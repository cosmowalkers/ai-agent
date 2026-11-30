import { HTTPException } from "hono/http-exception";
import {
  DEFAULT_CUSTOM_MODEL_HOSTS,
  type ChatLlmConfig,
} from "@repo/contracts";
import type { ApiEnv } from "@/env";

export type ChatProviderConfig = {
  apiKey: string;
  baseURL: string;
  model: string;
  wireApi: "chat_completions" | "responses";
  reasoningEffort?: ChatLlmConfig["reasoningEffort"];
};

type ChatRequest = {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  signal: AbortSignal;
};

export class ModelGatewayError extends Error {
  constructor(readonly timedOut = false) {
    super(
      timedOut
        ? "模型响应超时，请稍后重试"
        : "暂时没有连上模型，请检查模型配置后重试",
    );
  }
}

function validateProviderConfig(
  provider: ChatProviderConfig,
  env: ApiEnv,
  custom: boolean,
) {
  let url: URL;
  try {
    url = new URL(provider.baseURL);
  } catch {
    throw new HTTPException(400, { message: "模型服务地址无效" });
  }

  const allowedHosts =
    env.CUSTOM_MODEL_ALLOWED_HOSTS === undefined
      ? [...DEFAULT_CUSTOM_MODEL_HOSTS]
      : env.CUSTOM_MODEL_ALLOWED_HOSTS.split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean);
  if (
    (url.protocol !== "https:" &&
      !(env.APP_ENV !== "production" && !custom && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    ((custom || env.APP_ENV === "production") && url.port) ||
    (custom &&
      (!allowedHosts.includes(url.hostname) ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(url.hostname) ||
        /^[\d.]+$/.test(url.hostname) ||
        /\.(?:localhost|local|internal)$/.test(url.hostname)))
  ) {
    throw new HTTPException(400, {
      message:
        "模型服务地址须使用 HTTPS 和管理员允许的服务域名，不能包含端口、凭据、查询参数或片段",
    });
  }

  return url;
}

export function createModelGateway(params: {
  customConfig?: ChatLlmConfig;
  env: ApiEnv;
}) {
  const provider: ChatProviderConfig = {
    ...(params.customConfig ?? {
    apiKey: params.env.DEEPSEEK_API_KEY ?? "",
    baseURL: params.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
    model: params.env.DEEPSEEK_MODEL ?? "deepseek-chat",
    }),
    wireApi: params.customConfig?.wireApi ?? "chat_completions",
  };
  if (!provider.apiKey) {
    throw new HTTPException(503, {
      message: "默认模型尚未配置，请在设置中填写自定义模型",
    });
  }
  const url = validateProviderConfig(
    provider,
    params.env,
    Boolean(params.customConfig),
  );
  const endpoint = new URL(
    provider.wireApi === "responses" ? "responses" : "chat/completions",
    `${url.toString().replace(/\/+$/, "")}/`,
  );

  return {
    providerConfig: { ...provider, baseURL: url.toString().replace(/\/+$/, "") },
    async streamChat(request: ChatRequest) {
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            authorization: `Bearer ${provider.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: provider.model,
            stream: true,
            ...(provider.wireApi === "responses"
              ? {
                  input: request.messages,
                  store: false,
                  ...(provider.reasoningEffort
                    ? { reasoning: { effort: provider.reasoningEffort } }
                    : {}),
                }
              : {
                  messages: request.messages,
                  ...(provider.reasoningEffort
                    ? { reasoning_effort: provider.reasoningEffort }
                    : {}),
                }),
          }),
          signal: request.signal,
          redirect: "manual",
        });
      } catch {
        throw new ModelGatewayError(
          request.signal.reason instanceof DOMException &&
            request.signal.reason.name === "TimeoutError",
        );
      }

      if (!response.ok || !response.body) {
        await response.body?.cancel().catch(() => {});
        throw new ModelGatewayError();
      }

      return response;
    },
  };
}

// LangChain/OpenAI SDK calls must retain the direct gateway's egress limits.
// Only the already validated provider's exact endpoint may receive credentials.
export function createStructuredModelFetch(provider: ChatProviderConfig): typeof fetch {
  const endpoint = new URL(
    provider.wireApi === "responses" ? "responses" : "chat/completions",
    `${provider.baseURL.replace(/\/+$/, "")}/`,
  ).toString();
  return async (input, init) => {
    const target = input instanceof Request ? input.url : String(input);
    if (target !== endpoint) throw new ModelGatewayError();
    const response = await fetch(input, { ...init, redirect: "manual" });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new ModelGatewayError();
    }
    const reader = response.body.getReader();
    let received = 0;
    return new Response(new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { value, done } = await reader.read();
          if (done) {
            reader.releaseLock();
            controller.close();
            return;
          }
          received += value.byteLength;
          if (received > 256 * 1024) throw new ModelGatewayError();
          controller.enqueue(value);
        } catch {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
          controller.error(new ModelGatewayError());
        }
      },
      async cancel() {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      },
    }), response);
  };
}
