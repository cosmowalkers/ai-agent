"use client";

import { useEffect, useState } from "react";
import { Brain, Check, ChevronDown, Heart, KeyRound, LoaderCircle, Palette, Save, Send, Trash2, X } from "lucide-react";
import { Tabs } from "radix-ui";
import type { AgentCareScene, AgentMemory, UpsertAgentCarePlanRequest } from "@repo/contracts";
import { ThemeSelector } from "@/providers/theme-provider";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { clearLocalLlmConfig, readLocalLlmConfig, saveLocalLlmConfig, type LocalLlmConfig } from "@/auth/local-llm-config";
import { deleteMemory, getMemories, getWorkspace, updateMemoryEnabled } from "@/api/chat/chat.api";
import { generateAgentCareEvent, getAgentCareEvents, getAgentCarePlan, updateAgentCarePlan } from "@/api/agent/care.api";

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
type Notice = { error?: boolean; text: string };

function SettingsPanel({ onUpdated }: { onUpdated?: () => void }) {
  const [compact, setCompact] = useState(false);
  const [config, setConfig] = useState<LocalLlmConfig>(defaultConfig);
  const [modelNotice, setModelNotice] = useState<Notice | null>(null);
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [memories, setMemories] = useState<AgentMemory[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [memoryReady, setMemoryReady] = useState(false);
  const [memoryPending, setMemoryPending] = useState(false);
  const [memoryError, setMemoryError] = useState("");
  const [memoryNotice, setMemoryNotice] = useState("");
  const [agentId, setAgentId] = useState("");
  const [careForm, setCareForm] = useState<UpsertAgentCarePlanRequest>(defaultCareForm);
  const [careEvents, setCareEvents] = useState<Awaited<ReturnType<typeof getAgentCareEvents>>["events"]>([]);
  const [careLoading, setCareLoading] = useState(true);
  const [carePending, setCarePending] = useState(false);
  const [careError, setCareError] = useState("");
  const [careNotice, setCareNotice] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AgentMemory | "all" | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const sync = () => setCompact(media.matches);
    sync(); media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => { const saved = readLocalLlmConfig(); if (saved) setConfig(saved); }, []);
  useEffect(() => {
    let mounted = true;
    setLoading(true); setMemoryError(""); setCareError(""); setCareLoading(true);
    void (async () => {
      try {
        const [workspace, page] = await Promise.all([getWorkspace(), getMemories()]);
        if (!mounted) return;
        setAgentId(workspace.agentId);
        setMemoryEnabled(workspace.memoryEnabled); setMemoryReady(true);
        setMemories(page.memories); setCursor(page.nextCursor);
        try {
          const [planResult, eventsResult] = await Promise.all([
            getAgentCarePlan(workspace.agentId),
            getAgentCareEvents(workspace.agentId),
          ]);
          if (!mounted) return;
          const { plan } = planResult;
          setCareForm({
            enabled: plan.enabled,
            frequency: plan.frequency,
            preferredTime: plan.preferredTime,
            scenes: plan.scenes,
            tone: plan.tone,
            customPrompt: plan.customPrompt,
          });
          setCareEvents(eventsResult.events);
        } catch (error) {
          if (mounted) setCareError(error instanceof Error ? error.message : "读取主动关怀失败");
        } finally {
          if (mounted) setCareLoading(false);
        }
      } catch (error) {
        if (mounted) {
          const message = error instanceof Error ? error.message : "读取设置失败";
          setMemoryError(message);
          setCareError(message);
          setCareLoading(false);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [reload]);

  function updateConfig<K extends keyof LocalLlmConfig>(key: K, value: LocalLlmConfig[K]) {
    setConfig((current) => ({ ...current, [key]: value })); setModelNotice(null);
  }

  return <Tabs.Root defaultValue="appearance" className="settings-layout" orientation={compact ? "horizontal" : "vertical"}>
    <Tabs.List className="settings-nav" aria-label="设置分类">
      <Tabs.Trigger value="appearance"><Palette size={18} />外观</Tabs.Trigger>
      <Tabs.Trigger value="memory"><Brain size={18} />长期记忆</Tabs.Trigger>
      <Tabs.Trigger value="care"><Heart size={18} />主动关怀</Tabs.Trigger>
      <Tabs.Trigger value="model"><KeyRound size={18} />模型服务</Tabs.Trigger>
    </Tabs.List>
    <div className="settings-panels">
      <Tabs.Content value="appearance" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><Palette size={20} /><div><h2 id="appearance-title">外观</h2><p>选择浅色、深色，或跟随系统。</p></div></div>
        <ThemeSelector />
        <div className="appearance-note"><span className="cow-wordmark">Cow</span><p>按你的节奏聊。</p></div>
      </section>
      </Tabs.Content>
      <Tabs.Content value="memory" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><Brain size={20} /><div><h2 id="memory-title">长期记忆</h2><p>在新的对话里，记住你分享过的偏好和想法。</p></div>
          <button className="cow-switch" type="button" role="switch" aria-label="启用长期记忆" aria-checked={memoryEnabled} disabled={!memoryReady || loading || memoryPending}
            onClick={async () => {
              setMemoryPending(true); setMemoryError("");
              try { const result = await updateMemoryEnabled(!memoryEnabled); setMemoryEnabled(result.memoryEnabled); setMemoryNotice(result.memoryEnabled ? "长期记忆已开启。" : "长期记忆已关闭，已有记忆仍保留，但不会用于聊天或新增。"); }
              catch (error) { setMemoryError(error instanceof Error ? error.message : "保存失败"); }
              finally { setMemoryPending(false); }
            }}><span /></button>
        </div>
        <p className="settings-help">关闭后，Cow 不再读取或新增长期记忆。删除一段对话不会清除独立保存的记忆，你可以在这里单独删除。</p>
        {memoryError && <div className="error-notice" role="alert">{memoryError}<button className="text-link" onClick={() => setReload((current) => current + 1)}>重新读取</button></div>}
        {memoryNotice && <p className="success-notice" role="status"><Check size={16} />{memoryNotice}</p>}
        <div className="memory-list" aria-busy={loading}>
          {loading ? <p className="memory-empty"><LoaderCircle className="spinning" size={17} />正在读取记忆</p> : memories.length === 0 ? <div className="memory-empty"><Brain size={24} /><p>{memoryError ? "暂时无法读取记忆。" : "还没有长期记忆。"}</p><span>聊到偏好，或告诉 Cow「记住这件事」时，它会尝试记下来。</span></div> : memories.map((memory) =>
            <div className="memory-row" key={memory.id}><div><span className="memory-type">{memory.type}</span><p>{memory.content}</p><time dateTime={new Date(memory.createdAtMs).toISOString()}>{new Date(memory.createdAtMs).toLocaleDateString("zh-CN")}</time></div><button className="icon-button danger-text" type="button" aria-label={`删除记忆：${memory.content.slice(0, 20)}`} disabled={memoryPending} onClick={() => { setDeleteTarget(memory); setDeleteOpen(true); }}><Trash2 size={17} /></button></div>
          )}
        </div>
        {cursor && <button className="load-more" disabled={loading || memoryPending} onClick={async () => {
          setMemoryPending(true);
          try { const page = await getMemories(cursor); setMemories((current) => [...current, ...page.memories]); setCursor(page.nextCursor); }
          catch (error) { setMemoryError(error instanceof Error ? error.message : "读取失败"); }
          finally { setMemoryPending(false); }
        }}><ChevronDown size={15} />读取更多记忆</button>}
        {memories.length > 0 && <button className="text-link danger-text clear-memories" disabled={memoryPending} onClick={() => { setDeleteTarget("all"); setDeleteOpen(true); }}><Trash2 size={15} />清除全部记忆</button>}
      </section>
      </Tabs.Content>
      <Tabs.Content value="care" className="settings-panel">
      <section className="settings-section">
        <div className="settings-section-title"><Heart size={20} /><div><h2 id="care-title">主动关怀</h2><p>让 Cow 在合适的时候，主动留一句话给你。</p></div>
          <button className="cow-switch" type="button" role="switch" aria-label="启用主动关怀" aria-checked={careForm.enabled} disabled={carePending || careLoading}
            onClick={() => setCareForm((current) => ({ ...current, enabled: !current.enabled }))}><span /></button>
        </div>
        <p className="settings-help">当前版本由你手动生成关怀消息；它会进入真实聊天记录，并在你打开聊天后标记为已读。</p>
        {careError && <div className="error-notice" role="alert">{careError}<button className="text-link" onClick={() => setReload((current) => current + 1)}>重新读取</button></div>}
        <div className="model-fields">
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
          <label className="field full-field">自定义关怀文案（可选）<textarea value={careForm.customPrompt ?? ""} maxLength={800} rows={3} placeholder="例如：记得提醒我早点休息。" onChange={(event) => setCareForm((current) => ({ ...current, customPrompt: event.target.value || null }))} /></label>
        </div>
        {careNotice && <p className="success-notice" role="status"><Check size={16} />{careNotice}</p>}
        <div className="model-actions">
          <button className="button button-secondary" type="button" disabled={carePending || careLoading || !agentId} onClick={async () => {
            if (!agentId || careForm.scenes.length === 0) return;
            setCarePending(true); setCareError(""); setCareNotice("");
            try {
              const result = await updateAgentCarePlan(agentId, careForm);
              setCareForm({ enabled: result.plan.enabled, frequency: result.plan.frequency, preferredTime: result.plan.preferredTime, scenes: result.plan.scenes, tone: result.plan.tone, customPrompt: result.plan.customPrompt });
              setCareNotice("主动关怀计划已保存。");
              onUpdated?.();
            } catch (error) { setCareError(error instanceof Error ? error.message : "保存失败"); }
            finally { setCarePending(false); }
          }}>{carePending ? <LoaderCircle size={16} className="spinning" /> : <Save size={16} />}保存计划</button>
          <button className="button button-primary" type="button" disabled={carePending || careLoading || !agentId} onClick={async () => {
            if (!agentId || careForm.scenes.length === 0) return;
            setCarePending(true); setCareError(""); setCareNotice("");
            try {
              const result = await generateAgentCareEvent(agentId, { scene: careForm.scenes[0] });
              setCareEvents((current) => [result.event, ...current.filter((event) => event.id !== result.event.id)]);
              setCareNotice("关怀消息已经留在聊天里。");
              onUpdated?.();
            } catch (error) { setCareError(error instanceof Error ? error.message : "生成失败"); }
            finally { setCarePending(false); }
          }}><Send size={16} />现在生成一条</button>
        </div>
        <div className="memory-list" aria-busy={careLoading}>
          {careLoading ? <p className="memory-empty"><LoaderCircle className="spinning" size={17} />正在读取关怀记录</p> : careEvents.length === 0 ? <div className="memory-empty"><Heart size={24} /><p>还没有主动关怀记录。</p><span>保存计划后，可以先手动生成一条消息试试。</span></div> : careEvents.map((event) =>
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
          const next = { ...config, baseURL: config.baseURL.trim().replace(/\/+$/, ""), model: config.model.trim(), apiKey: config.apiKey.trim(), providerName: config.providerName?.trim() || "自定义服务" };
          if (!next.baseURL || !next.model || !next.apiKey) { setModelNotice({ error: true, text: "请完整填写服务地址、模型名称和 API Key。" }); return; }
          try {
            const url = new URL(next.baseURL);
            if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) throw new Error();
          } catch { setModelNotice({ error: true, text: "服务地址需要使用 HTTPS，且不含端口、凭据、查询参数或片段。" }); return; }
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
            <label className="field full-field">服务地址<input value={config.baseURL} onChange={(event) => updateConfig("baseURL", event.target.value)} maxLength={300} placeholder="https://api.deepseek.com/v1" type="url" required spellCheck={false} /><span className="field-hint">填写 HTTPS API 根地址，无需附加 /chat/completions。默认支持 DeepSeek、OpenAI、OpenRouter、Moonshot 和阿里云百炼；其他服务需管理员允许。</span></label>
            <label className="field full-field">API Key<input value={config.apiKey} onChange={(event) => updateConfig("apiKey", event.target.value)} maxLength={400} placeholder="输入你的 API Key" type="password" required autoComplete="off" spellCheck={false} /><span className="field-hint">配置保存在当前浏览器，聊天时经 Cow 服务转发至你指定的模型服务，不同步保存到账户。</span></label>
          </div>
          {modelNotice && <p role={modelNotice.error ? "alert" : "status"} className={modelNotice.error ? "error-notice" : "success-notice"}>{!modelNotice.error && <Check size={16} />}{modelNotice.text}</p>}
          <div className="model-actions"><button className="text-link danger-text" type="button" onClick={() => {
            if (!clearLocalLlmConfig()) { setModelNotice({ error: true, text: "未能删除配置，请检查浏览器存储权限。" }); return; }
            setConfig(defaultConfig); setModelNotice({ text: "本地配置已清除，将使用平台模型。" });
          }}><Trash2 size={15} />清除本地配置</button><button type="submit" className="button button-primary"><Save size={16} />保存配置</button></div>
        </form>
      </section>
      </Tabs.Content>
    </div>
    <Dialog open={deleteOpen} onOpenChange={(open) => { if (!memoryPending) setDeleteOpen(open); }}>
      <DialogContent className="cow-dialog"><DialogTitle>{deleteTarget === "all" ? "清除全部长期记忆？" : "删除这条记忆？"}</DialogTitle><DialogDescription>删除后无法恢复。聊天记录会保留，未来聊天仍可能产生新的记忆；你也可以关闭长期记忆。</DialogDescription>
        {deleteTarget && deleteTarget !== "all" && <p className="memory-delete-content">{deleteTarget.content}</p>}
        <div className="dialog-actions"><button className="button button-secondary" disabled={memoryPending} onClick={() => setDeleteOpen(false)}>取消</button><button className="button button-danger" disabled={memoryPending} onClick={async () => {
          if (!deleteTarget) return;
          setMemoryPending(true); setMemoryError("");
          try {
            await deleteMemory(deleteTarget === "all" ? undefined : deleteTarget.id);
            setDeleteOpen(false); setMemoryNotice("记忆已删除。"); setReload((current) => current + 1);
          } catch (error) { setMemoryError(error instanceof Error ? error.message : "删除失败"); setDeleteOpen(false); }
          finally { setMemoryPending(false); }
        }}>{memoryPending ? <LoaderCircle size={16} className="spinning" /> : <Trash2 size={16} />}确认删除</button></div>
      </DialogContent>
    </Dialog>
  </Tabs.Root>;
}

export function SettingsDialog({ open, onOpenChange, onCloseAutoFocus, onUpdated }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onUpdated?: () => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="workspace-dialog settings-dialog" overlayClassName="workspace-overlay" showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus}>
      <header className="workspace-dialog-heading">
        <div><DialogTitle>设置</DialogTitle><DialogDescription>让 Cow 更合你的习惯。</DialogDescription></div>
        <DialogClose asChild><button className="icon-button" aria-label="关闭设置"><X size={20} /></button></DialogClose>
      </header>
      <SettingsPanel onUpdated={onUpdated} />
    </DialogContent>
  </Dialog>;
}
