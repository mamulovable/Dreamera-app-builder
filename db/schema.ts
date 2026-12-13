import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  SCREEN_LAYOUTS,
  SCREEN_STATUSES,
  type AgentEvent,
  type AppPlan,
} from "@/lib/agent-protocol";
import { BACKEND_STATES, type BackendServiceStatus } from "@/lib/backend-protocol";
import { CREDIT_REASONS, FREE_SIGNUP_CREDITS, PLAN_IDS } from "@/lib/plans";
import { PROJECT_PLATFORMS, PROJECT_STATUSES } from "@/lib/projects";
import { APP_BUILD_FORMATS, APP_BUILD_PLATFORMS, APP_BUILD_STATUSES, WEB_PUBLISH_STATUSES } from "@/lib/publish-protocol";

export const userPlan = pgEnum("user_plan", PLAN_IDS);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  /** The user's id in CloudHike Auth. */
  authUserId: text("auth_user_id").notNull().unique(),
  name: text("name"),
  email: text("email").notNull().unique(),
  /** Credits that never expire. Spent after `monthlyCredits`. */
  credits: integer("credits").default(FREE_SIGNUP_CREDITS).notNull(),
  /** Pro's credits for the current period. Replaced at each renewal, and gone when Pro ends. */
  monthlyCredits: integer("monthly_credits").default(0).notNull(),
  plan: userPlan("plan").default("free").notNull(),
  /** Bachs customer id (`cust_...`). Null until the first subscription checkout. */
  stripeCustomerId: text("stripe_customer_id").unique(),
  /** The Bachs subscription that makes this person Pro (`sub_...`). Null on Free. */
  stripeSubscriptionId: text("stripe_subscription_id"),
  currentPeriodEnd: timestamp("current_period_end"),
  /** They've downgraded: Pro lasts until `currentPeriodEnd`, and then they're on Free. */
  cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
  /** When we last applied a Bachs subscription event. An older delivery is ignored. */
  billingSyncedAt: timestamp("billing_synced_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const creditReason = pgEnum("credit_reason", CREDIT_REASONS);

/** Every change to a person's credits. */
export const creditTransactions = pgTable(
  "credit_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Kept after the project is deleted, since the credits were still spent. */
    projectId: uuid("project_id"),
    /** Negative when spent. */
    amount: integer("amount").notNull(),
    /** Both kinds of credit, after this change. */
    balanceAfter: integer("balance_after").notNull(),
    reason: creditReason("reason").notNull(),
    /** What this is for, so a retried request or a repeated webhook can't apply it twice. */
    reference: text("reference").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("credit_transactions_user_id_idx").on(table.userId)]
);

/** One Bachs checkout for Pro. `reference` is the checkout id (`chk_...`). */
export const billingPayments = pgTable(
  "billing_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reference: text("reference").notNull().unique(),
    /** Bachs subscription id, once the checkout has created one. */
    orderNo: text("order_no"),
    /** Minor units of `currency`, stored locally. Bachs itself uses decimal strings. */
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    /** pending, success, or failed. */
    status: text("status").default("pending").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    paidAt: timestamp("paid_at"),
  },
  (table) => [index("billing_payments_user_id_idx").on(table.userId)]
);

export const projectPlatform = pgEnum("project_platform", PROJECT_PLATFORMS);
export const projectStatus = pgEnum("project_status", PROJECT_STATUSES);
export const messageRole = pgEnum("message_role", ["user", "assistant"]);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    prompt: text("prompt").notNull(),
    platform: projectPlatform("platform").notNull(),
    status: projectStatus("status").default("planning").notNull(),
    /** The latest screen plan from the agent; null until it proposes one. */
    plan: jsonb("plan").$type<AppPlan>(),
    /** Listed on the home page, where anyone can run it on sample data. Only its owner can change this. */
    isPublic: boolean("is_public").default(false).notNull(),
    /** The owner allowed this app to call Dreamera AI. Provider keys stay on this server. */
    aiEnabled: boolean("ai_enabled").default(false).notNull(),
    /** CloudHike Storage key for the home-screen app icon, or a data: URL in local/dev without storage. */
    iconStorageKey: text("icon_storage_key"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("projects_user_id_idx").on(table.userId),
    index("projects_public_idx").on(table.id).where(sql`is_public`),
  ]
);

/** Reference files the user attached; the bytes live in CloudHike Storage. */
export const projectAssets = pgTable(
  "project_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull().unique(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("project_assets_project_id_idx").on(table.projectId)]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    /** The plan this assistant message proposed, so revisions stay in the chat history. */
    plan: jsonb("plan").$type<AppPlan>(),
    /** Finished with by a completed build: still shown in the chat, but the agent no longer reads it. */
    handled: boolean("handled").default(false).notNull(),
    /** From before the person started a new session: neither shown nor read by the agent. */
    archived: boolean("archived").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("messages_project_id_idx").on(table.projectId)]
);

export const screenStatus = pgEnum("screen_status", SCREEN_STATUSES);
export const screenLayout = pgEnum("screen_layout", SCREEN_LAYOUTS);

/** One generated screen of a project's app, built in `position` order. */
export const screens = pgTable(
  "screens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    status: screenStatus("status").default("pending").notNull(),
    layout: screenLayout("layout").default("home").notNull(),
    filePath: text("file_path").notNull(),
    code: text("code"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("screens_project_id_idx").on(table.projectId),
    uniqueIndex("screens_project_slug_idx").on(table.projectId, table.slug),
  ]
);

export const buildStatus = pgEnum("build_status", ["active", "finished"]);

/** One build of a project's screens, run by CloudHike Jobs one step at a time. */
export const builds = pgTable(
  "builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    status: buildStatus("status").default("active").notNull(),
    /** The Jobs run for the current step. */
    jobId: text("job_id"),
    /** The current step. Deliveries of earlier steps are duplicates. */
    step: integer("step").default(1).notNull(),
    /** Held by the execution allowed to write. A newer delivery of the step takes it over. */
    lease: uuid("lease"),
    lastSeq: integer("last_seq").default(0).notNull(),
    /** What this build was charged, so a failure can give back what it didn't finish. */
    creditsCharged: integer("credits_charged").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("builds_one_active_idx")
      .on(table.projectId)
      .where(sql`status = 'active'`),
  ]
);

/** What a build has streamed so far, in order. Browsers read this to follow the build. */
export const buildEvents = pgTable(
  "build_events",
  {
    buildId: uuid("build_id")
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    event: jsonb("event").$type<AgentEvent>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.buildId, table.seq] })]
);

/** A person's link to their CloudHike workspace. One token per person: connecting again replaces it. */
export const cloudhikeConnections = pgTable("cloudhike_connections", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Encrypted with `lib/cloudhike/crypto.ts`. */
  accessToken: text("access_token").notNull(),
  mcpUrl: text("mcp_url").notNull(),
  apiUrl: text("api_url").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const backendState = pgEnum("backend_state", BACKEND_STATES);

/** The CloudHike backend of one generated app. */
export const projectBackends = pgTable("project_backends", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  state: backendState("state").default("linked").notNull(),
  /** Kept after disconnecting, so connecting again reuses the same CloudHike project. */
  cloudhikeProjectId: text("cloudhike_project_id"),
  cloudhikeProjectSlug: text("cloudhike_project_slug"),
  services: jsonb("services").$type<BackendServiceStatus[]>().default([]).notNull(),
  /** The project's .env as JSON, encrypted with `lib/cloudhike/crypto.ts`. Null unless it's in use. */
  environment: text("environment"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const powerState = pgEnum("power_state", ["disconnected", "needs_project", "connected", "error"]);

/**
 * Installed Powers for a generated app (Supabase MCP, Resend, Paystack, …).
 * Secrets and OAuth tokens are sealed; `config` holds only non-secret public fields.
 */
export const projectPowers = pgTable(
  "project_powers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Catalog id: supabase | resend | brevo | paystack */
    powerId: text("power_id").notNull(),
    state: powerState("state").default("disconnected").notNull(),
    /** Sealed JSON credentials for Dreamera-wrapped Powers (Resend, Paystack). */
    credentials: text("credentials"),
    /** Sealed OAuth access token (Supabase MCP). */
    accessToken: text("access_token"),
    /** Sealed OAuth refresh token. */
    refreshToken: text("refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at"),
    oauthClientId: text("oauth_client_id"),
    /** Sealed OAuth client secret from dynamic registration. */
    oauthClientSecret: text("oauth_client_secret"),
    mcpUrl: text("mcp_url"),
    /** Non-secret config: project URL, anon key, from email, public key, … */
    config: jsonb("config").$type<Record<string, string>>().default({}).notNull(),
    error: text("error"),
    connectedAt: timestamp("connected_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("project_powers_project_id_power_id_idx").on(table.projectId, table.powerId),
    index("project_powers_project_id_idx").on(table.projectId),
  ]
);

/**
 * Third-party API keys for a generated app. Values are sealed; names are what
 * the workspace, agent, and admin see. Used by Dreamera's external proxy so the
 * app never ships the key.
 */
export const projectSecrets = pgTable(
  "project_secrets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Uppercase env-style name, e.g. OPENWEATHER_API_KEY. */
    name: text("name").notNull(),
    /** Encrypted with `lib/cloudhike/crypto.ts`. Never select for admin/list UIs. */
    value: text("value").notNull(),
    /** Short human label shown in the secrets dialog. */
    label: text("label"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("project_secrets_project_id_name_idx").on(table.projectId, table.name),
    index("project_secrets_project_id_idx").on(table.projectId),
  ]
);

/** Someone a project was shared with. They can open it and download it, but only its owner can change it. */
export const projectShares = pgTable(
  "project_shares",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index("project_shares_user_id_idx").on(table.userId),
  ]
);

/** A person's link to their GitHub account. One token per person: connecting again replaces it. */
export const githubConnections = pgTable("github_connections", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Encrypted with `lib/cloudhike/crypto.ts`. */
  accessToken: text("access_token").notNull(),
  login: text("login").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

/** The GitHub repository a project pushes to, and what the last push sent there. */
export const projectGithubRepos = pgTable("project_github_repos", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  lastBranch: text("last_branch"),
  lastCommitSha: text("last_commit_sha"),
  lastPushedAt: timestamp("last_pushed_at"),
  /** Each file's git blob id as last pushed by path, or null if it was removed. Null until the first push. */
  pushedFiles: jsonb("pushed_files").$type<Record<string, string | null>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

/** A person's link to their Expo account. One token per person: connecting again replaces it. */
export const expoConnections = pgTable("expo_connections", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Encrypted with `lib/cloudhike/crypto.ts`. */
  accessToken: text("access_token").notNull(),
  /** The Expo account that owns this person's EAS projects. */
  accountName: text("account_name").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

/** A project's native identity. Set once at its first build, because the stores tie an app to these ids for good. */
export const projectPublishing = pgTable("project_publishing", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  androidPackage: text("android_package").notNull(),
  iosBundleIdentifier: text("ios_bundle_identifier").notNull(),
  /** The last version asked for, which `app.json` carries on every export. */
  version: text("version").notNull(),
  easOwner: text("eas_owner").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const appBuildPlatform = pgEnum("app_build_platform", APP_BUILD_PLATFORMS);
export const appBuildFormat = pgEnum("app_build_format", APP_BUILD_FORMATS);
export const appBuildStatus = pgEnum("app_build_status", APP_BUILD_STATUSES);

/** One native build of an app, run by EAS. `builds` is the agent's screen generation. */
export const appBuilds = pgTable(
  "app_builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: appBuildPlatform("platform").notNull(),
    format: appBuildFormat("format").notNull(),
    version: text("version").notNull(),
    status: appBuildStatus("status").default("queued").notNull(),
    /** The EAS workflow run this build follows. `easBuildId` is only known once that run has started its build. */
    easRunId: text("eas_run_id"),
    easBuildId: text("eas_build_id"),
    artifactUrl: text("artifact_url"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("app_builds_project_id_idx").on(table.projectId),
    // Two at once would race for the app's next versionCode.
    uniqueIndex("app_builds_one_active_idx")
      .on(table.projectId)
      .where(sql`status in ('queued', 'building')`),
  ]
);

export type User = typeof users.$inferSelect;
export const webPublishStatus = pgEnum("web_publish_status", WEB_PUBLISH_STATUSES);

/** A project's website on EAS Hosting. One row per project: publishing again updates the same site. */
export const webPublishes = pgTable("web_publishes", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  status: webPublishStatus("status").notNull(),
  /** The EAS workflow run of the latest publish. Null until the project has reached Expo. */
  easRunId: text("eas_run_id"),
  /** The address the latest publish is going to, used if Expo's run doesn't report one. */
  targetUrl: text("target_url"),
  /** The address that's online now. Unlike the status, a failed update doesn't change it. */
  liveUrl: text("live_url"),
  error: text("error"),
  startedAt: timestamp("started_at").notNull(),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const aiCallTask = pgEnum("ai_call_task", ["text", "transcribe", "speech", "vision"]);
export const aiCallStatus = pgEnum("ai_call_status", ["succeeded", "failed", "blocked"]);

/** One AI request from a generated app. Snapshots keep the row readable after the project is deleted. */
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    userEmail: text("user_email").notNull(),
    projectTitle: text("project_title").notNull(),
    task: aiCallTask("task").notNull(),
    model: text("model"),
    status: aiCallStatus("status").notNull(),
    /** Dreamera credits taken for this call. Zero when it was blocked before a charge. */
    credits: integer("credits").default(0).notNull(),
    refunded: boolean("refunded").default(false).notNull(),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    totalTokens: integer("total_tokens"),
    audioSeconds: doublePrecision("audio_seconds"),
    inputPreview: text("input_preview"),
    outputPreview: text("output_preview"),
    inputBytes: integer("input_bytes"),
    error: text("error"),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ai_calls_created_at_idx").on(table.createdAt),
    index("ai_calls_user_id_idx").on(table.userId),
    index("ai_calls_project_id_idx").on(table.projectId),
  ]
);

/** One model call while planning or building an app. Token counts come from the provider. */
export const builderCalls = pgTable(
  "builder_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    /** Set when the call ran inside a build, so usage can settle that build's credits. */
    buildId: uuid("build_id"),
    userEmail: text("user_email").notNull(),
    projectTitle: text("project_title").notNull(),
    /** planner, screen, component, foundation, data, or page. */
    kind: text("kind").notNull(),
    label: text("label").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    status: text("status").notNull(),
    inputTokens: integer("input_tokens").default(0).notNull(),
    cachedInputTokens: integer("cached_input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    totalTokens: integer("total_tokens").default(0).notNull(),
    error: text("error"),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("builder_calls_created_at_idx").on(table.createdAt),
    index("builder_calls_project_id_idx").on(table.projectId),
    index("builder_calls_build_id_idx").on(table.buildId),
  ]
);

/** Which provider plans and builds apps. One row, id "default". Blank models use the env default. */
export const builderSettings = pgTable("builder_settings", {
  id: text("id").primaryKey().default("default"),
  primaryProvider: text("primary_provider").default("cloudhike").notNull(),
  cloudhikePlannerModel: text("cloudhike_planner_model"),
  cloudhikeBuilderModel: text("cloudhike_builder_model"),
  geminiPlannerModel: text("gemini_planner_model"),
  geminiBuilderModel: text("gemini_builder_model"),
  openrouterPlannerModel: text("openrouter_planner_model"),
  openrouterBuilderModel: text("openrouter_builder_model"),
  /** Fallback USD per 1 million input tokens when a model has no row in modelPrices. */
  inputPricePerMillion: doublePrecision("input_price_per_million").default(0).notNull(),
  /** Fallback USD per 1 million output tokens when a model has no row in modelPrices. */
  outputPricePerMillion: doublePrecision("output_price_per_million").default(0).notNull(),
  /** Per-model USD prices: { [modelId]: { input, output } } for 1 million tokens each. */
  modelPrices: jsonb("model_prices")
    .$type<Record<string, { input: number; output: number }>>()
    .default({})
    .notNull(),
  updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const adminAuditAction = pgEnum("admin_audit_action", [
  "grant-credits",
  "set-public",
  "delete-project",
  "fail-build",
  "set-builder",
  "delete-secret",
]);

/** What an operator did in /admin. Tokens and billing ids are never written here. */
export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminUserId: integer("admin_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    action: adminAuditAction("action").notNull(),
    targetUserId: integer("target_user_id").references(() => users.id, { onDelete: "set null" }),
    targetProjectId: uuid("target_project_id"),
    detail: jsonb("detail").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("admin_audit_log_admin_user_id_idx").on(table.adminUserId),
    index("admin_audit_log_created_at_idx").on(table.createdAt),
  ]
);

/** Expo push tokens registered by generated apps (one row per device token). */
export const appPushTokens = pgTable(
  "app_push_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Expo push token, e.g. ExponentPushToken[…]. */
    token: text("token").notNull(),
    /** End-user id from the app's auth (CloudHike / Supabase), when known. */
    appUserId: text("app_user_id"),
    email: text("email"),
    platform: text("platform"),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("app_push_tokens_project_token_idx").on(table.projectId, table.token),
    index("app_push_tokens_project_id_idx").on(table.projectId),
  ]
);

/** One Ops push campaign — for Dreamera tracking (accepted / failed counts). */
export const appPushCampaigns = pgTable(
  "app_push_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    total: integer("total").default(0).notNull(),
    accepted: integer("accepted").default(0).notNull(),
    failed: integer("failed").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("app_push_campaigns_project_id_idx").on(table.projectId)]
);

/** Owner broadcasts that customers see inside the generated app (bell / inbox). */
export const appInboxMessages = pgTable(
  "app_inbox_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("app_inbox_messages_project_id_idx").on(table.projectId)]
);

/** Per-customer read state for in-app inbox messages. */
export const appInboxReads = pgTable(
  "app_inbox_reads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => appInboxMessages.id, { onDelete: "cascade" }),
    appUserId: text("app_user_id").notNull(),
    readAt: timestamp("read_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("app_inbox_reads_unique_idx").on(table.projectId, table.messageId, table.appUserId),
    index("app_inbox_reads_project_id_idx").on(table.projectId),
  ]
);

export type NewUser = typeof users.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type ProjectAsset = typeof projectAssets.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Screen = typeof screens.$inferSelect;
export type ProjectBackend = typeof projectBackends.$inferSelect;
export type ProjectSecret = typeof projectSecrets.$inferSelect;
export type ProjectPublishing = typeof projectPublishing.$inferSelect;
export type AppBuild = typeof appBuilds.$inferSelect;
export type WebPublish = typeof webPublishes.$inferSelect;
export type AdminAuditLog = typeof adminAuditLog.$inferSelect;
export type AppPushToken = typeof appPushTokens.$inferSelect;
export type AppPushCampaign = typeof appPushCampaigns.$inferSelect;
export type AppInboxMessage = typeof appInboxMessages.$inferSelect;
