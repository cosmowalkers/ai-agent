"use client"

import { getAdminServerEnv } from './env.server'

export function AdminEnvBadge() {
  const env = getAdminServerEnv()

  return (
    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      <span className="rounded-full border border-border px-3 py-1">
        admin server {env.APP_ENV}
      </span>
      <span className="rounded-full border border-border px-3 py-1">
        {env.API_BASE_URL}
      </span>
    </div>
  )
}