import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/card";
import { getAdminServerEnv } from "@/src/env.server";
import { AdminEnvBadge } from "@/src/admin-env-badge";

export default function Home() {
  const env = getAdminServerEnv();
  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-6 py-12 md:px-10">
      <div className="mb-8 space-y-2">
        <p className="text-sm font-medium text-muted-foreground">父子模拟器 / 内部控制台</p>
        <h1 className="text-3xl font-semibold tracking-tight">管理控制台</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          当前版本先提供运行环境诊断，后续可在这里接入 Agent、记忆审计和受控能力管理。
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>运行环境</CardTitle>
          <CardDescription>
            仅展示服务端读取到的部署配置，不包含密钥或用户对话内容。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">运行环境</p>
              <p className="mt-1 font-medium">{env.APP_ENV}</p>
            </div>
            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">API 服务地址</p>
              <p className="mt-1 break-all font-medium">{env.API_BASE_URL}</p>
            </div>
          </div>
          <AdminEnvBadge />
        </CardContent>
      </Card>
    </main>
  );
}
