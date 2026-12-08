"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { Brain, Check, ChevronDown, Heart, KeyRound, LoaderCircle, Palette, RotateCcw, Save, Send, Trash2, X } from "lucide-react";
import { Tabs } from "radix-ui";
import type { AgentCareEvent, AgentCareScene, AgentMemory, UpsertAgentCarePlanRequest } from "@repo/contracts";
import { ThemeSelector } from "@/providers/theme-provider";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { clearLocalLlmConfig, readLocalLlmConfig, saveLocalLlmConfig, type LocalLlmConfig } from "@/auth/local-llm-config";
import { deleteMemory, getMemories, getWorkspace, updateMemoryEnabled } from "@/api/chat/chat.api";
import { generateAgentCareEvent, getAgentCareEvents, getAgentCarePlan, updateAgentCarePlan } from "@/api/agent/care.api";
import { testModelConnection } from "@/api/system/model.api";

const defaultConfig: LocalLlmConfig = {
  enabled: false, providerName: "自定义服务", baseURL: "https://api.deepseek.com/v1",
  model: "deepseek-chat", apiKey: "", wireApi: "chat_completions",
};
const defaultCareForm: UpsertAgentCarePlanRequest = {
  enabled: false,
  frequency: "daily",
  preferredTime: "21:30",
  scenes: ["long_absence", "night"],
  tone: "gentle",
  customPrompt: null,
};
const careSceneLabels: Record<AgentCareScene, string> = {
  morning: "早安",
  night: "晚安",
  long_absence: "久未聊天",
  stress_support: "压力陪伴",
  relationship_warmup: "关系升温",
  anniversary: "特别节点",
};
const memoryTypeLabels: Record<string, string> = {
  preset_family: "家庭设定",
  family_context: "家庭信息",
  relationship_context: "关系信息",
};

function getMemoryTypeLabel(type: string) {
  return memoryTypeLabels[type] ?? (/[\u3400-\u9fff]/u.test(type) ? type : "其他记忆");
}

function cleanMemoryContent(content: string) {
  return content
    .replace(/^\[(?:family_context|relationship_context|preset_family)\]\s*/iu, "")
    .trim();
}
type Notice = { error?: boolean; text: string };

function useSettingsResource<T>(enabled: boolean, load: () => Promise<T>) {
  const [data, setResourceData] = useState<T | null>(null);
  const revision = useRef(0);
  const setData = useCallback((next: SetStateAction<T | null>) => {
    revision.current += 1;
    setResourceData(next);
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const startedAtRevision = revision.current;
    setLoading(true); setError("");
    void load().then((result) => { if (mounted && startedAtRevision === revision.current) setResourceData(result); })
      .catch((error) => { if (mounted) setError(error instanceof Error ? error.message : "读取失败"); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [enabled, load, reload]);
  return { data, setData, loading, error, retry: () => setReload((current) => current + 1) };
}

function careFields(plan: UpsertAgentCarePlanRequest): UpsertAgentCarePlanRequest {
  return { enabled: plan.enabled, frequency: plan.frequency, preferredTime: plan.preferredTime,
    scenes: plan.scenes, tone: plan.tone, customPrompt: plan.customPrompt };
}

function SettingsPanel({ open, onUpdated, onCareGenerated, onPendingChange }: {
  open: boolean;
  onUpdated?: () => void;
  onCareGenerated?: (event: AgentCareEvent) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const [tab, setTab] = useState("appearance");
  const [visited, setVisited] = useState<string[]>([]);
  const [compact, setCompact] = useState(false);
  const [config, setConfig] = useState<LocalLlmConfig>(defaultConfig);
  const [modelNotice, setModelNotice] = useState<Notice | null>(null);
  const [modelTesting, setModelTesting] = useState(false);
  const [memoryPending, setMemoryPending] = useState(false);
  const [memoryError, setMemoryError] = useState("");
  const [memoryNotice, setMemoryNotice] = useState("");
  const [memoryRefreshing, setMemoryRefreshing] = useState(false);
  const memoryRefreshAbort = useRef<AbortController | null>(null);
  const [careDraft, setCareDraft] = useState<UpsertAgentCarePlanRequest | null>(null);
  const [carePending, setCarePending] = useState(false);
  const [careError, setCareError] = useState("");
  const [careNotice, setCareNotice] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AgentMemory | "all" | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // SettingsPanel stays mounted while the Radix dialog is closed. Include the
  // dialog state in the resource gate so reopening the panel always refreshes
  // memories that may have been written by the chat turn's background task.
  const workspace = useSettingsResource(open && (visited.includes("memory") || visited.includes("care")), getWorkspace);
  const memoryPage = useSettingsResource(open && visited.includes("memory"), getMemories);
  const agentId = workspace.data?.agentId ?? "";
  const loadCarePlan = useCallback(() => getAgentCarePlan(agentId), [agentId]);
  const loadCareEvents = useCallback(() => getAgentCareEvents(agentId), [agentId]);
  const carePlan = useSettingsResource(visited.includes("care") && !!agentId, loadCarePlan);
  const events = useSettingsResource(visited.includes("care") && !!agentId, loadCareEvents);
  const memoryEnabled = workspace.data?.memoryEnabled ?? true;
  const memoryReady = !!workspace.data;
  const memories = memoryPage.data?.memories ?? [];
  const cursor = memoryPage.data?.nextCursor;
  const loading = memoryPage.loading;
  const careForm = careDraft ?? (carePlan.data ? careFields(carePlan.data.plan) : defaultCareForm);
  const careDirty = !!careDraft && JSON.stringify(careFields(careDraft)) !== JSON.stringify(carePlan.data ? careFields(carePlan.data.plan) : defaultCareForm);
  const careLoading = carePlan.loading || workspace.loading;
  const careReady = !!carePlan.data && !!agentId;
  const careEvents = events.data?.events ?? [];
  const refreshMemoryFirstPage = useCallback(async () => {
    memoryRefreshAbort.current?.abort();
    const controller = new AbortController();
    memoryRefreshAbort.current = controller;
    setMemoryRefreshing(true);
    try {
      const firstPage = await getMemories(undefined, controller.signal);
      if (controller.signal.aborted) return;
      setMemoryError("");
      memoryPage.setData((current) => {
        const existing = current?.memories ?? [];
        const incomingIds = new Set(firstPage.memories.map((memory) => memory.id));
        return {
          memories: [
            ...firstPage.memories,
            ...existing.filter((memory) => !incomingIds.has(memory.id)),
          ],
          // Preserve a cursor for pages the user already loaded. A background
          // refresh must not make those older rows disappear.
          nextCursor: current?.nextCursor ?? firstPage.nextCursor,
        };
      });
    } catch (error) {
      if (!controller.signal.aborted) setMemoryError(error instanceof Error ? error.message : "读取失败");
    } finally {
      if (memoryRefreshAbort.current === controller) setMemoryRefreshing(false);
    }
  }, [memoryPage.setData]);
  useEffect(() => {
    if (!open || tab !== "memory" || memoryPending || deleteOpen) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const refresh = async () => {
      if (document.visibilityState === "visible") await refreshMemoryFirstPage();
      if (!stopped) timer = setTimeout(() => void refresh(), 2000);
    };
    timer = setTimeout(() => void refresh(), 1500);
    return () => { stopped = true; clearTimeout(timer); memoryRefreshAbort.current?.abort(); };
  }, [open, tab, memoryPending, deleteOpen, refreshMemoryFirstPage]);
  function setCareForm(update: (current: UpsertAgentCarePlanRequest) => UpsertAgentCarePlanRequest) {
    setCareDraft((current) => update(current ?? careForm));
    setCareNotice("");
  }
  useEffect(() => { onPendingChange(carePending); return () => onPendingChange(false); }, [carePending, onPendingChange]);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const sync = () => setCompact(media.matches);
    sync(); media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => { const saved = readLocalLlmConfig(); if (saved) setConfig(saved); }, []);
  function updateConfig<K extends keyof LocalLlmConfig>(key: K, value: LocalLlmConfig[K]) {
    setConfig((current) => ({ ...current, [key]: value })); setModelNotice(null);
  }
  function normalizedModelConfig(): LocalLlmConfig {
    return {
      ...config,
      baseURL: config.baseURL.trim().replace(/\/+$/, ""),
      model: config.model.trim(),
      apiKey: config.apiKey.trim(),
      providerName: config.providerName?.trim() || "自定义服务",
    };
  }
  function validateModelConfig(next: LocalLlmConfig) {
    if (!next.baseURL || !next.model || !next.apiKey) {
      setModelNotice({ error: true, text: "请完整填写服务地址、模型名称和 API Key。" });
      return false;
    }
    try {
      const url = new URL(next.baseURL);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) throw new Error();
    } catch {
      setModelNotice({ error: true, text: "服务地址需要使用 HTTPS，且不含端口、凭据、查询参数或片段。" });
      return false;
    }
    return true;
  }

  return <Tabs.Root value={tab} onValueChange={(value) => { setTab(value); setVisited((current) => current.includes(value) ? current : [...current, value]); }} className="settings-layout" orientation={compact ? "horizontal" : "vertical"}>
    <Tabs.List className="settings-nav" aria-label="设置分类">
      <Tabs.Trigger value="appearance"><Palette size={18} />外观</Tabs.Trigger>
      <Tabs.Trigger value="memory"><Brain size={18} />家庭记忆</Tabs.Trigger>
      <Tabs.Trigger value="care"><Heart size={18} />家庭主动消息</Tabs.Trigger>
      <Tabs.Trigger value="model"><KeyRound size={18} />模型服务</Tabs.Trigger>
    </Tabs.List>
    <div className="settings-panels">
      <Tabs.Content value="appearance" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><Palette size={20} /><div><h2 id="appearance-title">外观</h2><p>选择浅色、深色，或跟随系统。</p></div></div>
        <ThemeSelector />
        <div className="appearance-note"><span className="cow-wordmark">父子模拟器</span><p>按你们的节奏，慢慢聊。</p></div>
      </section>
      </Tabs.Content>
      <Tabs.Content value="memory" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><Brain size={20} /><div><h2 id="memory-title">家庭记忆</h2><p>记录爸爸、妈妈、周野和奶奶在对话里反复提到的重要事情。</p></div>
          <button className="cow-switch" type="button" role="switch" aria-label="启用家庭记忆" aria-checked={memoryEnabled} disabled={!memoryReady || workspace.loading || memoryPending}
            onClick={async () => {
              setMemoryPending(true); setMemoryError("");
              try { const result = await updateMemoryEnabled(!memoryEnabled); workspace.setData(result); setMemoryError(""); setMemoryNotice(result.memoryEnabled ? "家庭记忆已开启。" : "家庭记忆已关闭，已有记忆仍保留，但不会用于聊天或新增。"); }
              catch (error) { setMemoryError(error instanceof Error ? error.message : "保存失败"); }
              finally { setMemoryPending(false); }
            }}><span /></button>
        </div>
        <p className="settings-help">关闭后，周野不再读取或新增家庭记忆。删除一段对话不会清除独立保存的记忆，你可以在这里单独删除。</p>
        <p className="settings-help">每轮完整回复后会在后台确认是否需要保存，处理可能需要几十秒。本页打开时会自动刷新；具体结果可在对应回复的流程详情中查看。</p>
        <button className="text-link" type="button" disabled={memoryRefreshing || memoryPending || loading} onClick={() => void refreshMemoryFirstPage()}><RotateCcw size={14} className={memoryRefreshing ? "spinning" : undefined} />刷新记忆</button>
        {workspace.error && <div className="error-notice" role="alert">{workspace.error}<button className="text-link" disabled={workspace.loading} onClick={workspace.retry}>重新读取设置</button></div>}
        {memoryPage.error && <div className="error-notice" role="alert">{memoryPage.error}<button className="text-link" disabled={loading || memoryPending} onClick={memoryPage.retry}>重新读取记忆</button></div>}
        {memoryError && <div className="error-notice" role="alert">{memoryError}</div>}
        {memoryNotice && <p className="success-notice" role="status"><Check size={16} />{memoryNotice}</p>}
        <div className="memory-list" aria-busy={loading}>
          {loading ? <p className="memory-empty"><LoaderCircle className="spinning" size={17} />正在读取家庭记忆</p> : memories.length === 0 ? <div className="memory-empty"><Brain size={24} /><p>{memoryPage.error ? "暂时无法读取家庭记忆。" : "还没有家庭记忆。"}</p><span>聊到家人的近况，或告诉周野「记住这件事」时，它会尝试记下来。</span></div> : memories.map((memory) =>
            <div className="memory-row" key={memory.id}><div><span className="memory-type">{getMemoryTypeLabel(memory.type)}</span><p>{cleanMemoryContent(memory.content)}</p><time dateTime={new Date(memory.createdAtMs).toISOString()}>{new Date(memory.createdAtMs).toLocaleDateString("zh-CN")}</time></div><button className="icon-button danger-text" type="button" aria-label={`删除记忆：${cleanMemoryContent(memory.content).slice(0, 20)}`} disabled={memoryPending} onClick={() => { setDeleteTarget(memory); setDeleteOpen(true); }}><Trash2 size={17} /></button></div>
          )}
        </div>
        {cursor && <button className="load-more" disabled={loading || memoryPending} onClick={async () => {
          setMemoryPending(true);
          try { const page = await getMemories(cursor!); memoryPage.setData((current) => ({ memories: [...(current?.memories ?? []), ...page.memories], nextCursor: page.nextCursor })); }
          catch (error) { setMemoryError(error instanceof Error ? error.message : "读取失败"); }
          finally { setMemoryPending(false); }
        }}><ChevronDown size={15} />读取更多记忆</button>}
        {memories.length > 0 && <button className="text-link danger-text clear-memories" disabled={memoryPending} onClick={() => { setDeleteTarget("all"); setDeleteOpen(true); }}><Trash2 size={15} />清除全部记忆</button>}
      </section>
      </Tabs.Content>
      <Tabs.Content value="care" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><Heart size={20} /><div><h2 id="care-title">家庭主动消息</h2><p>让周野在合适的时候，带着家里的近况主动留一句话给你。</p></div>
          <button className="cow-switch" type="button" role="switch" aria-label="启用家庭主动消息" aria-checked={careForm.enabled} disabled={carePending || careLoading || !careReady}
            onClick={() => setCareForm((current) => ({ ...current, enabled: !current.enabled }))}><span /></button>
        </div>
        <p className="settings-help">周野可以主动聊考试、爸爸加班，以及妈妈和奶奶带来的同住日常；消息会进入真实聊天记录。</p>
        {workspace.error && <div className="error-notice" role="alert">{workspace.error}<button className="text-link" disabled={workspace.loading} onClick={workspace.retry}>重新读取设置</button></div>}
        {carePlan.error && <div className="error-notice" role="alert">{carePlan.error}<button className="text-link" disabled={carePending || careLoading} onClick={carePlan.retry}>重新读取计划</button></div>}
        {careError && <div className="error-notice" role="alert">{careError}</div>}
        {careLoading && <p className="settings-help" role="status">正在读取关怀计划…</p>}
        <fieldset className="model-fields care-fields" disabled={carePending || careLoading || !careReady}>
          <label className="field">频率<select value={careForm.frequency} onChange={(event) => setCareForm((current) => ({ ...current, frequency: event.target.value as UpsertAgentCarePlanRequest["frequency"] }))}>
            <option value="daily">每天</option><option value="weekly">每周</option><option value="custom">自定义（暂按每天计算）</option>
          </select></label>
          <label className="field">偏好时间<input type="time" value={careForm.preferredTime ?? ""} onChange={(event) => setCareForm((current) => ({ ...current, preferredTime: event.target.value || null }))} /></label>
          <label className="field">语气<select value={careForm.tone} onChange={(event) => setCareForm((current) => ({ ...current, tone: event.target.value as UpsertAgentCarePlanRequest["tone"] }))}>
            <option value="light">轻松</option><option value="gentle">温柔</option><option value="intimate">亲密</option>
          </select></label>
          <div className="field"><span>关怀场景</span><div className="care-scenes">{(Object.keys(careSceneLabels) as AgentCareScene[]).map((scene) =>
            <label className="care-scene" key={scene}><input type="checkbox" checked={careForm.scenes.includes(scene)} onChange={() => setCareForm((current) => {
              const scenes = current.scenes.includes(scene) ? current.scenes.filter((item) => item !== scene) : [...current.scenes, scene];
              return { ...current, scenes: scenes.length > 0 ? scenes : current.scenes };
            })} />{careSceneLabels[scene]}</label>
          )}</div></div>
          <label className="field full-field">自定义家庭提醒（可选）<textarea value={careForm.customPrompt ?? ""} maxLength={800} rows={3} placeholder="例如：让周野提醒爸爸别总是只问成绩。" onChange={(event) => setCareForm((current) => ({ ...current, customPrompt: event.target.value || null }))} /></label>
        </fieldset>
        {careDirty && <p className="settings-help" role="status">计划有未保存的修改。生成前会先保存这些修改。</p>}
        {carePending && <p className="settings-help" role="status">正在保存或生成，请稍候再关闭设置。</p>}
        {careNotice && <p className="success-notice" role="status"><Check size={16} />{careNotice}</p>}
        <div className="model-actions">
          <button className="button button-secondary" type="button" disabled={carePending || careLoading || !careReady || !careDirty} onClick={async () => {
            if (!agentId || careForm.scenes.length === 0) return;
            setCarePending(true); setCareError(""); setCareNotice("");
            try {
              const result = await updateAgentCarePlan(agentId, careForm);
              carePlan.setData(result); setCareDraft(null);
              setCareNotice("家庭主动消息计划已保存。");
              onUpdated?.();
            } catch (error) { setCareError(error instanceof Error ? error.message : "保存失败"); }
            finally { setCarePending(false); }
          }}>{carePending ? <LoaderCircle size={16} className="spinning" /> : <Save size={16} />}保存计划</button>
          <button className="button button-primary" type="button" disabled={carePending || careLoading || !careReady} onClick={async () => {
            if (!agentId || careForm.scenes.length === 0) return;
            setCarePending(true); setCareError(""); setCareNotice("");
            try {
              if (careDirty) {
                const saved = await updateAgentCarePlan(agentId, careForm);
                carePlan.setData(saved); setCareDraft(null);
                setCareNotice("计划已保存，正在生成关怀消息。");
              }
              const result = await generateAgentCareEvent(agentId, { scene: careForm.scenes[0] });
              events.setData((current) => ({ events: [result.event, ...(current?.events ?? []).filter((event) => event.id !== result.event.id)] }));
              setCareNotice("关怀消息已经留在聊天里。");
              onCareGenerated?.(result.event);
              onUpdated?.();
            } catch (error) { setCareError(error instanceof Error ? error.message : "生成失败"); }
            finally { setCarePending(false); }
          }}><Send size={16} />{careDirty ? "保存并生成一条" : "现在生成一条"}</button>
        </div>
        {events.error && <div className="error-notice" role="alert">{events.error}<button className="text-link" disabled={events.loading || carePending} onClick={events.retry}>重新读取记录</button></div>}
        <div className="memory-list" aria-busy={events.loading}>
          {events.loading ? <p className="memory-empty"><LoaderCircle className="spinning" size={17} />正在读取家庭消息记录</p> : careEvents.length === 0 ? <div className="memory-empty"><Heart size={24} /><p>{events.error ? "暂时无法读取家庭消息记录。" : "还没有家庭主动消息。"}</p><span>保存计划后，可以先手动生成一条家庭消息试试。</span></div> : careEvents.map((event) =>
            <div className="memory-row" key={event.id}><div><span className="memory-type">{careSceneLabels[event.scene]}</span><p>{event.message}</p><time dateTime={new Date(event.generatedAtMs).toISOString()}>{new Date(event.generatedAtMs).toLocaleString("zh-CN")}</time></div></div>
          )}
        </div>
      </section>
      </Tabs.Content>
      <Tabs.Content value="model" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><KeyRound size={20} /><div><h2 id="model-title">自定义模型</h2><p>默认使用平台模型，也可以连接兼容服务。</p></div>
          <button className="cow-switch" type="button" role="switch" aria-label="启用自定义模型" aria-checked={config.enabled} onClick={() => {
            if (config.enabled) {
              const saved = readLocalLlmConfig();
              const success = saved ? saveLocalLlmConfig({ ...saved, enabled: false }) : clearLocalLlmConfig();
              if (!success) { setModelNotice({ error: true, text: "浏览器不允许更新配置，请检查存储权限。" }); return; }
              setConfig((current) => ({ ...current, enabled: false }));
              setModelNotice({ text: "已切换至平台模型。" });
            } else {
              updateConfig("enabled", true);
              setModelNotice({ text: "填写并保存配置后生效。" });
            }
          }}><span /></button>
        </div>
        <form onSubmit={(event) => {
          event.preventDefault(); setModelNotice(null);
          const next = normalizedModelConfig();
          if (!validateModelConfig(next)) return;
          if (!saveLocalLlmConfig(next)) { setModelNotice({ error: true, text: "浏览器不允许保存配置，请检查存储权限。" }); return; }
          setConfig(next); setModelNotice({ text: next.enabled ? "配置已保存，下一条消息开始使用自定义模型。" : "配置已保存。开启并保存后，聊天会使用自定义模型。" });
        }}>
          <div className="model-fields">
            <label className="field">服务名称<input value={config.providerName ?? ""} onChange={(event) => updateConfig("providerName", event.target.value)} maxLength={80} placeholder="自定义服务" /></label>
            <label className="field">模型名称<input value={config.model} onChange={(event) => updateConfig("model", event.target.value)} maxLength={120} placeholder="deepseek-chat" required spellCheck={false} /></label>
            <label className="field">接口协议<select value={config.wireApi ?? "chat_completions"} onChange={(event) => updateConfig("wireApi", event.target.value as LocalLlmConfig["wireApi"])}>
              <option value="chat_completions">Chat Completions</option><option value="responses">Responses</option>
            </select></label>
            <label className="field">推理强度<select value={config.reasoningEffort ?? ""} onChange={(event) => updateConfig("reasoningEffort", (event.target.value || undefined) as LocalLlmConfig["reasoningEffort"])}>
              <option value="">模型默认</option><option value="none">None</option><option value="minimal">Minimal</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="xhigh">Xhigh</option>
            </select><span className="field-hint">仅在模型支持时选择，安全判断和聊天共用此配置。</span></label>
            <label className="field full-field">服务地址<input value={config.baseURL} onChange={(event) => updateConfig("baseURL", event.target.value)} maxLength={300} placeholder="https://api.deepseek.com/v1" type="url" required spellCheck={false} /><span className="field-hint">填写任意公开 HTTPS API 根地址，无需附加 /chat/completions。地址不能包含端口、用户名、密码、查询参数或片段。</span></label>
            <label className="field full-field">API Key<input value={config.apiKey} onChange={(event) => updateConfig("apiKey", event.target.value)} maxLength={400} placeholder="输入你的 API Key" type="password" required autoComplete="off" spellCheck={false} /><span className="field-hint">配置保存在当前浏览器，聊天时经父子模拟器服务转发至你指定的模型服务，不同步保存到账户。</span></label>
          </div>
          {modelNotice && <p role={modelNotice.error ? "alert" : "status"} className={modelNotice.error ? "error-notice" : "success-notice"}>{!modelNotice.error && <Check size={16} />}{modelNotice.text}</p>}
          <div className="model-actions"><button className="text-link danger-text" type="button" disabled={modelTesting} onClick={() => {
            if (!clearLocalLlmConfig()) { setModelNotice({ error: true, text: "未能删除配置，请检查浏览器存储权限。" }); return; }
            setConfig(defaultConfig); setModelNotice({ text: "本地配置已清除，将使用平台模型。" });
          }}><Trash2 size={15} />清除本地配置</button><div className="model-actions-main"><button type="button" className="button button-secondary" disabled={modelTesting} onClick={async () => {
            const next = normalizedModelConfig();
            setModelNotice(null);
            if (!validateModelConfig(next)) return;
            setModelTesting(true);
            try {
              const result = await testModelConnection(next);
              setModelNotice({ text: `连接成功，${result.providerName} / ${result.model} 可以使用。` });
            } catch (error) {
              setModelNotice({ error: true, text: error instanceof Error ? error.message : "连接测试失败，请重试" });
            } finally {
              setModelTesting(false);
            }
          }}>{modelTesting ? <LoaderCircle size={16} className="spinning" /> : <Send size={16} />}测试连接</button><button type="submit" className="button button-primary" disabled={modelTesting}><Save size={16} />保存配置</button></div></div>
        </form>
      </section>
      </Tabs.Content>
    </div>
    <Dialog open={deleteOpen} onOpenChange={(open) => { if (!memoryPending) setDeleteOpen(open); }}>
      <DialogContent className="cow-dialog"><DialogTitle>{deleteTarget === "all" ? "清除全部家庭记忆？" : "删除这条家庭记忆？"}</DialogTitle><DialogDescription>删除后无法恢复。父子聊天记录会保留，未来聊天仍可能产生新的家庭记忆；你也可以关闭家庭记忆。</DialogDescription>
        {deleteTarget && deleteTarget !== "all" && <p className="memory-delete-content">{deleteTarget.content}</p>}
        <div className="dialog-actions"><button className="button button-secondary" disabled={memoryPending} onClick={() => setDeleteOpen(false)}>取消</button><button className="button button-danger" disabled={memoryPending} onClick={async () => {
          if (!deleteTarget) return;
          setMemoryPending(true); setMemoryError("");
          try {
            await deleteMemory(deleteTarget === "all" ? undefined : deleteTarget.id);
            setDeleteOpen(false); setMemoryNotice("记忆已删除。");
            memoryPage.setData((current) => current ? { ...current, memories: deleteTarget === "all" ? [] : current.memories.filter((item) => item.id !== deleteTarget.id), ...(deleteTarget === "all" ? { nextCursor: null } : {}) } : current);
          } catch (error) { setMemoryError(error instanceof Error ? error.message : "删除失败"); setDeleteOpen(false); }
          finally { setMemoryPending(false); }
        }}>{memoryPending ? <LoaderCircle size={16} className="spinning" /> : <Trash2 size={16} />}确认删除</button></div>
      </DialogContent>
    </Dialog>
  </Tabs.Root>;
}

export function SettingsDialog({ open, onOpenChange, onCloseAutoFocus, onUpdated, onCareGenerated }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onUpdated?: () => void;
  onCareGenerated?: (event: AgentCareEvent) => void;
}) {
  const [pending, setPending] = useState(false);
  return <Dialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
    <DialogContent className="workspace-dialog settings-dialog" overlayClassName="workspace-overlay" showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus}>
      <header className="workspace-dialog-heading">
        <div><DialogTitle>家庭设置</DialogTitle><DialogDescription>让周野更懂爸爸、妈妈、奶奶和你们家的节奏。</DialogDescription></div>
        <DialogClose asChild><button className="icon-button" aria-label="关闭设置" disabled={pending}><X size={20} /></button></DialogClose>
      </header>
      <SettingsPanel open={open} onUpdated={onUpdated} onCareGenerated={onCareGenerated} onPendingChange={setPending} />
    </DialogContent>
  </Dialog>;
}
