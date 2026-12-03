import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  status: text("status").notNull(),
  displayName: text("display_name"),
  avatarUrl: text("avatar_url"),
  primaryEmailId: text("primary_email_id"),
  createdAtMs: integer("created_at_ms").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull(),
  lastLoginAtMs: integer("last_login_at_ms"),
});

export const authLoginAttempts = sqliteTable("auth_login_attempts", {
  attemptKey: text("attempt_key").primaryKey(),
  failureCount: integer("failure_count").notNull(),
  resetAtMs: integer("reset_at_ms").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull(),
});

export const defaultAvatarVersions = sqliteTable(
  "default_avatar_versions",
  {
    id: text("id").primaryKey(),
    avatarKey: text("avatar_key").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (table) => [
    index("idx_default_avatar_versions_created_at_ms").on(table.createdAtMs),
  ],
);

export const userEmails = sqliteTable(
  "user_emails",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    email: text("email").notNull(),
    normalizedEmail: text("normalized_email").notNull(),
    isPrimary: integer("is_primary").notNull().default(0),
    isVerified: integer("is_verified").notNull().default(0),
    verifiedAtMs: integer("verified_at_ms"),
    source: text("source").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_user_emails_normalized_email_unique").on(
      table.normalizedEmail,
    ),
    uniqueIndex("idx_user_emails_user_normalized_unique").on(
      table.userId,
      table.normalizedEmail,
    ),
    index("idx_user_emails_user_id").on(table.userId),
  ],
);

export const passwordCredentials = sqliteTable(
  "password_credentials",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    emailId: text("email_id").notNull(),
    passwordHash: text("password_hash").notNull(),
    passwordAlgo: text("password_algo").notNull(),
    passwordUpdatedAtMs: integer("password_updated_at_ms").notNull(),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntilMs: integer("locked_until_ms"),
    mustResetPassword: integer("must_reset_password").notNull().default(0),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    index("idx_password_credentials_user_id").on(table.userId),
    index("idx_password_credentials_email_id").on(table.emailId),
  ],
);

export const applications = sqliteTable(
  "applications",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (table) => [uniqueIndex("idx_applications_code_unique").on(table.code)],
);

export const applicationAuthMethods = sqliteTable(
  "application_auth_methods",
  {
    id: text("id").primaryKey(),
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    enabled: integer("enabled").notNull().default(1),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_application_auth_methods_application_provider_unique").on(
      table.applicationId,
      table.provider,
    ),
    index("idx_application_auth_methods_application_id").on(
      table.applicationId,
    ),
  ],
);

export const roles = sqliteTable(
  "roles",
  {
    id: text("id").primaryKey(),
    applicationId: text("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
    disabledAtMs: integer("disabled_at_ms"),
    deletedAtMs: integer("deleted_at_ms"),
  },
  (table) => [
    uniqueIndex("idx_roles_application_code_unique").on(
      table.applicationId,
      table.code,
    ),
  ],
);

export const userRoleBindings = sqliteTable(
  "user_role_bindings",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    grantedAtMs: integer("granted_at_ms").notNull(),
    revokedAtMs: integer("revoked_at_ms"),
  },
  (table) => [
    index("idx_user_role_bindings_user_id").on(table.userId),
    index("idx_user_role_bindings_role_id").on(table.roleId),
  ],
);

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    applicationId: text("application_id").notNull(),
    sessionType: text("session_type").notNull(),
    deviceName: text("device_name"),
    userAgent: text("user_agent"),
    ip: text("ip"),
    lastSeenAtMs: integer("last_seen_at_ms"),
    createdAtMs: integer("created_at_ms").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    revokedAtMs: integer("revoked_at_ms"),
    revokeReason: text("revoke_reason"),
  },
  (table) => [
    index("idx_auth_sessions_user_id").on(table.userId),
    index("idx_auth_sessions_application_id").on(table.applicationId),
  ],
);

export const refreshTokens = sqliteTable(
  "refresh_tokens",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    jtiHash: text("jti_hash").notNull(),
    parentTokenId: text("parent_token_id"),
    issuedAtMs: integer("issued_at_ms").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    usedAtMs: integer("used_at_ms"),
    revokedAtMs: integer("revoked_at_ms"),
    replacedByTokenId: text("replaced_by_token_id"),
  },
  (table) => [
    index("idx_refresh_tokens_session_id").on(table.sessionId),
    uniqueIndex("idx_refresh_tokens_jti_hash_unique").on(table.jtiHash),
  ],
);

export const userAgentCompanions = sqliteTable(
  "user_agent_companions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    handle: text("handle").notNull(),
    headline: text("headline").notNull(),
    lastActiveAtMs: integer("last_active_at_ms"),
    status: text("status").notNull().default("active"),
    relationship: text("relationship").notNull(),
    topic: text("topic").notNull(),
    chemistry: text("chemistry").notNull(),
    chemistryLabel: text("chemistry_label").notNull(),
    rhythm: text("rhythm").notNull(),
    profileNote: text("profile_note").notNull(),
    defaultPrompt: text("default_prompt"),
    guardrailsPrompt: text("guardrails_prompt"),
    imageKey: text("image_key"),
    lastAssistantMessage: text("last_assistant_message"),
    memoryEnabled: integer("memory_enabled", { mode: "boolean" }).notNull().default(true),
    memoryRevision: integer("memory_revision").notNull().default(0),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_user_agent_companions_user_handle_unique").on(
      table.userId,
      table.handle,
    ),
    index("idx_user_agent_companions_user_status_updated").on(
      table.userId,
      table.status,
      table.updatedAtMs,
    ),
    index("idx_user_agent_companions_user_last_active").on(
      table.userId,
      table.lastActiveAtMs,
    ),
  ],
);

export const agentConversations = sqliteTable(
  "agent_conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    title: text("title"),
    summary: text("summary"),
    messageCount: integer("message_count").notNull().default(0),
    lastMessageAtMs: integer("last_message_at_ms"),
    activeTurnId: text("active_turn_id"),
    activeTurnStartedAtMs: integer("active_turn_started_at_ms"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    index("idx_agent_conversations_user_agent").on(
      table.userId,
      table.agentId,
    ),
    index("idx_agent_conversations_user_updated").on(
      table.userId,
      table.updatedAtMs,
    ),
    index("idx_agent_conversations_agent_last_message").on(
      table.agentId,
      table.lastMessageAtMs,
    ),
  ],
);

export const agentConversationMessages = sqliteTable(
  "agent_conversation_messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => agentConversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    status: text("status").notNull().default("completed"),
    clientMessageId: text("client_message_id"),
    metadataJson: text("metadata_json"),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_agent_messages_conversation_client_id_unique")
      .on(table.conversationId, table.clientMessageId)
      .where(sql`${table.clientMessageId} IS NOT NULL`),
    index("idx_agent_messages_conversation_created").on(
      table.conversationId,
      table.createdAtMs,
      table.id,
    ),
    index("idx_agent_messages_user_agent_created").on(
      table.userId,
      table.agentId,
      table.createdAtMs,
      table.id,
    ),
  ],
);

export const agentMessageFeedbacks = sqliteTable(
  "agent_message_feedbacks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => agentConversations.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => agentConversationMessages.id, { onDelete: "cascade" }),
    rating: text("rating").notNull(),
    reason: text("reason"),
    note: text("note"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_agent_message_feedbacks_user_message_unique").on(
      table.userId,
      table.messageId,
    ),
    index("idx_agent_message_feedbacks_user_agent_updated").on(
      table.userId,
      table.agentId,
      table.updatedAtMs,
    ),
  ],
);

export const agentCarePlans = sqliteTable(
  "agent_care_plans",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    enabled: integer("enabled").notNull(),
    frequency: text("frequency").notNull(),
    preferredTime: text("preferred_time"),
    scenesJson: text("scenes_json").notNull(),
    tone: text("tone").notNull(),
    customPrompt: text("custom_prompt"),
    nextRunAtMs: integer("next_run_at_ms"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_agent_care_plans_user_agent_unique").on(
      table.userId,
      table.agentId,
    ),
    index("idx_agent_care_plans_next_run").on(
      table.enabled,
      table.nextRunAtMs,
    ),
  ],
);

export const agentCareEvents = sqliteTable(
  "agent_care_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    carePlanId: text("care_plan_id").references(() => agentCarePlans.id, {
      onDelete: "set null",
    }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => agentConversations.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => agentConversationMessages.id, { onDelete: "cascade" }),
    scene: text("scene").notNull(),
    status: text("status").notNull(),
    message: text("message").notNull(),
    metadataJson: text("metadata_json"),
    generatedAtMs: integer("generated_at_ms").notNull(),
    readAtMs: integer("read_at_ms"),
  },
  (table) => [
    index("idx_agent_care_events_agent_generated").on(
      table.userId,
      table.agentId,
      table.generatedAtMs,
      table.id,
    ),
    index("idx_agent_care_events_message").on(table.messageId),
  ],
);

export const agentMemories = sqliteTable(
  "agent_memories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    content: text("content").notNull(),
    normalizedKey: text("normalized_key"),
    correctionKey: text("correction_key"),
    correctionPolarity: integer("correction_polarity"),
    importance: integer("importance").notNull().default(3),
    status: text("status").notNull().default("active"),
    sourceMessageId: text("source_message_id").references(
      () => agentConversationMessages.id,
      { onDelete: "set null" },
    ),
    // Snapshots survive deletion of the source conversation.
    sourceExcerpt: text("source_excerpt"),
    sourceCreatedAtMs: integer("source_created_at_ms"),
    supersedesMemoryId: text("supersedes_memory_id"),
    supersededByMemoryId: text("superseded_by_memory_id"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_agent_memories_active_normalized_unique")
      .on(table.userId, table.agentId, table.normalizedKey)
      .where(sql`${table.status} = 'active' AND ${table.normalizedKey} IS NOT NULL`),
    uniqueIndex("idx_agent_memories_active_correction_unique")
      .on(table.userId, table.agentId, table.correctionKey)
      .where(sql`${table.status} = 'active' AND ${table.correctionKey} IS NOT NULL`),
    index("idx_agent_memories_user_agent_status_importance").on(
      table.userId,
      table.agentId,
      table.status,
      table.importance,
      table.updatedAtMs,
    ),
    index("idx_agent_memories_agent_source_message").on(
      table.agentId,
      table.sourceMessageId,
    ),
  ],
);

export const subscriptionPlans = sqliteTable(
  "subscription_plans",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull(),
    agentLimit: integer("agent_limit").notNull(),
    supportsGroupChat: integer("supports_group_chat").notNull().default(0),
    supportsMultiAgent: integer("supports_multi_agent").notNull().default(0),
    supportsDiscovery: integer("supports_discovery").notNull().default(0),
    priceMinor: integer("price_minor").notNull().default(0),
    currency: text("currency").notNull().default("CNY"),
    billingInterval: text("billing_interval").notNull().default("monthly"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
    disabledAtMs: integer("disabled_at_ms"),
    deletedAtMs: integer("deleted_at_ms"),
  },
  (table) => [
    uniqueIndex("idx_subscription_plans_code_unique").on(table.code),
    index("idx_subscription_plans_status").on(table.status),
  ],
);

export const userSubscriptionBindings = sqliteTable(
  "user_subscription_bindings",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planId: text("plan_id")
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: "restrict" }),
    status: text("status").notNull(),
    source: text("source").notNull(),
    assignedAtMs: integer("assigned_at_ms").notNull(),
    assignedByUserId: text("assigned_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAtMs: integer("expires_at_ms"),
    revokedAtMs: integer("revoked_at_ms"),
  },
  (table) => [
    uniqueIndex("idx_user_subscription_bindings_one_active")
      .on(table.userId)
      .where(sql`${table.status} = 'active'`),
    index("idx_user_subscription_bindings_user_id").on(table.userId),
    index("idx_user_subscription_bindings_plan_id").on(table.planId),
    index("idx_user_subscription_bindings_status").on(table.status),
  ],
);

// Skill control-plane and run-plane records. Built-in implementations are
// registered in code; these tables store their published index, scoped
// configuration, state and audit trail.
export const skillDefinitions = sqliteTable(
  "skill_definitions",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    kind: text("kind").notNull(),
    owner: text("owner").notNull(),
    status: text("status").notNull(),
    currentVersion: text("current_version").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    index("idx_skill_definitions_status").on(table.status),
  ],
);

export const skillVersions = sqliteTable(
  "skill_versions",
  {
    id: text("id").primaryKey(),
    skillId: text("skill_id")
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    manifestJson: text("manifest_json").notNull(),
    contentDigest: text("content_digest").notNull(),
    runtimeEntry: text("runtime_entry").notNull(),
    releasedAtMs: integer("released_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_skill_versions_skill_version_unique").on(
      table.skillId,
      table.version,
    ),
    index("idx_skill_versions_skill_released").on(
      table.skillId,
      table.releasedAtMs,
    ),
  ],
);

export const skillBindings = sqliteTable(
  "skill_bindings",
  {
    id: text("id").primaryKey(),
    skillId: text("skill_id")
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: "cascade" }),
    skillVersion: text("skill_version").notNull().default("latest-compatible"),
    scopeType: text("scope_type").notNull(),
    scopeId: text("scope_id"),
    enabled: integer("enabled", { mode: "boolean" }).notNull(),
    priorityOverride: integer("priority_override"),
    configJson: text("config_json"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
  },
  (table) => [
    uniqueIndex("idx_skill_bindings_scope_unique").on(
      table.skillId,
      table.scopeType,
      table.scopeId,
    ),
    index("idx_skill_bindings_scope").on(
      table.scopeType,
      table.scopeId,
      table.updatedAtMs,
    ),
  ],
);

export const skillSessions = sqliteTable(
  "skill_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: "cascade" }),
    skillVersion: text("skill_version").notNull(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => agentConversations.id, { onDelete: "cascade" }),
    chatScope: text("chat_scope").notNull().default("single_chat"),
    bindingSource: text("binding_source").notNull().default("system"),
    scopeType: text("scope_type").notNull().default("conversation"),
    scopeId: text("scope_id"),
    status: text("status").notNull(),
    currentStep: text("current_step").notNull(),
    stateJson: text("state_json").notNull(),
    pendingQuestion: text("pending_question"),
    lastSourceMessageId: text("last_source_message_id"),
    lastSystemInstruction: text("last_system_instruction"),
    revision: integer("revision").notNull().default(0),
    expiresAtMs: integer("expires_at_ms"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
    completedAtMs: integer("completed_at_ms"),
    cancelledAtMs: integer("cancelled_at_ms"),
  },
  (table) => [
    index("idx_skill_sessions_scope_status").on(
      table.userId,
      table.chatScope,
      table.scopeType,
      table.scopeId,
      table.status,
      table.updatedAtMs,
    ),
    index("idx_skill_sessions_conversation_status").on(
      table.conversationId,
      table.status,
      table.updatedAtMs,
    ),
    index("idx_skill_sessions_expiry").on(table.status, table.expiresAtMs),
    uniqueIndex("idx_skill_sessions_one_open_scope")
      .on(
        table.userId,
        table.chatScope,
        table.scopeType,
        table.scopeId,
      )
      .where(sql`${table.status} IN ('active', 'waiting_user')`),
  ],
);

export const skillRuns = sqliteTable(
  "skill_runs",
  {
    id: text("id").primaryKey(),
    skillId: text("skill_id")
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: "cascade" }),
    skillVersion: text("skill_version").notNull(),
    skillKind: text("skill_kind").notNull().default("prompt"),
    sessionId: text("session_id").references(() => skillSessions.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => agentConversations.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    selectionReason: text("selection_reason").notNull(),
    candidateCount: integer("candidate_count").notNull().default(0),
    selectionSource: text("selection_source").notNull(),
    status: text("status").notNull(),
    latencyMs: integer("latency_ms"),
    tokenUsage: integer("token_usage"),
    toolCallCount: integer("tool_call_count").notNull().default(0),
    errorCode: text("error_code"),
    metadataJson: text("metadata_json"),
    createdAtMs: integer("created_at_ms").notNull(),
    completedAtMs: integer("completed_at_ms"),
  },
  (table) => [
    index("idx_skill_runs_conversation_created").on(
      table.conversationId,
      table.createdAtMs,
    ),
    index("idx_skill_runs_skill_created").on(
      table.skillId,
      table.createdAtMs,
    ),
    index("idx_skill_runs_user_created").on(table.userId, table.createdAtMs),
  ],
);

export const skillArtifacts = sqliteTable(
  "skill_artifacts",
  {
    id: text("id").primaryKey(),
    skillRunId: text("skill_run_id")
      .notNull()
      .references(() => skillRuns.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    contentJson: text("content_json").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (table) => [
    index("idx_skill_artifacts_run_created").on(
      table.skillRunId,
      table.createdAtMs,
    ),
  ],
);

export const skillPermissionGrants = sqliteTable(
  "skill_permission_grants",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: "cascade" }),
    skillVersion: text("skill_version").notNull(),
    permission: text("permission").notNull(),
    scopeType: text("scope_type").notNull(),
    scopeId: text("scope_id"),
    grantedByUserId: text("granted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("active"),
    grantedAtMs: integer("granted_at_ms"),
    revokedAtMs: integer("revoked_at_ms"),
    expiresAtMs: integer("expires_at_ms"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull().default(0),
  },
  (table) => [
    index("idx_skill_permission_grants_scope").on(
      table.skillId,
      table.scopeType,
      table.scopeId,
    ),
  ],
);

export const skillToolExecutions = sqliteTable(
  "skill_tool_executions",
  {
    id: text("id").primaryKey(),
    skillId: text("skill_id").notNull().references(() => skillDefinitions.id, { onDelete: "cascade" }),
    skillVersion: text("skill_version").notNull(),
    toolId: text("tool_id").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull().references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull().references(() => agentConversations.id, { onDelete: "cascade" }),
    sourceMessageId: text("source_message_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    inputDigest: text("input_digest").notNull(),
    outputJson: text("output_json"),
    status: text("status").notNull(),
    errorCode: text("error_code"),
    latencyMs: integer("latency_ms"),
    createdAtMs: integer("created_at_ms").notNull(),
    completedAtMs: integer("completed_at_ms"),
  },
  (table) => [
    uniqueIndex("idx_skill_tool_executions_idempotency_unique").on(table.userId, table.idempotencyKey),
    index("idx_skill_tool_executions_user_created").on(table.userId, table.createdAtMs),
  ],
);

export const skillAuditEvents = sqliteTable(
  "skill_audit_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    skillId: text("skill_id").notNull(),
    skillVersion: text("skill_version").notNull(),
    action: text("action").notNull(),
    decision: text("decision").notNull(),
    scopeType: text("scope_type"),
    scopeId: text("scope_id"),
    targetId: text("target_id"),
    metadataJson: text("metadata_json"),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (table) => [
    index("idx_skill_audit_events_user_created").on(table.userId, table.createdAtMs),
    index("idx_skill_audit_events_skill_created").on(table.skillId, table.createdAtMs),
  ],
);

export const skillBackgroundJobs = sqliteTable(
  "skill_background_jobs",
  {
    id: text("id").primaryKey(),
    skillId: text("skill_id").notNull().references(() => skillDefinitions.id, { onDelete: "cascade" }),
    skillVersion: text("skill_version").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull().references(() => userAgentCompanions.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull().references(() => agentConversations.id, { onDelete: "cascade" }),
    payloadJson: text("payload_json").notNull(),
    permissionGrantId: text("permission_grant_id"),
    status: text("status").notNull(),
    scheduledAtMs: integer("scheduled_at_ms").notNull(),
    nextAttemptAtMs: integer("next_attempt_at_ms").notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull(),
    revision: integer("revision").notNull().default(0),
    leaseUntilMs: integer("lease_until_ms"),
    lastErrorCode: text("last_error_code"),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull(),
    completedAtMs: integer("completed_at_ms"),
    cancelledAtMs: integer("cancelled_at_ms"),
  },
  (table) => [
    index("idx_skill_background_jobs_due").on(table.status, table.nextAttemptAtMs),
    index("idx_skill_background_jobs_user_updated").on(table.userId, table.updatedAtMs),
  ],
);
