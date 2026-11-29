import { and, eq, isNull, sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";
import type { ApiDb } from "@/db/client";
import { subscriptionPlans, userSubscriptionBindings } from "@/db/schema";

export async function findActiveSubscriptionForUser(db: ApiDb, userId: string) {
  return db
    .select({
      id: userSubscriptionBindings.id,
      userId: userSubscriptionBindings.userId,
      planId: userSubscriptionBindings.planId,
      source: userSubscriptionBindings.source,
      assignedAtMs: userSubscriptionBindings.assignedAtMs,
      expiresAtMs: userSubscriptionBindings.expiresAtMs,
      planCode: subscriptionPlans.code,
      planName: subscriptionPlans.name,
      planStatus: subscriptionPlans.status,
      agentLimit: subscriptionPlans.agentLimit,
      supportsGroupChat: subscriptionPlans.supportsGroupChat,
      supportsMultiAgent: subscriptionPlans.supportsMultiAgent,
      supportsDiscovery: subscriptionPlans.supportsDiscovery,
    })
    .from(userSubscriptionBindings)
    .innerJoin(
      subscriptionPlans,
      eq(subscriptionPlans.id, userSubscriptionBindings.planId),
    )
    .where(
      and(
        eq(userSubscriptionBindings.userId, userId),
        eq(userSubscriptionBindings.status, "active"),
        eq(subscriptionPlans.status, "active"),
        sql`(${userSubscriptionBindings.expiresAtMs} IS NULL OR ${userSubscriptionBindings.expiresAtMs} > ${Date.now()})`,
      ),
    )
    .limit(1)
    .get();
}

export async function findSubscriptionHistoryForUser(
  db: ApiDb,
  userId: string,
) {
  return db
    .select({
      id: userSubscriptionBindings.id,
      userId: userSubscriptionBindings.userId,
      planId: userSubscriptionBindings.planId,
      planCode: subscriptionPlans.code,
      planName: subscriptionPlans.name,
      status: userSubscriptionBindings.status,
      source: userSubscriptionBindings.source,
      assignedAtMs: userSubscriptionBindings.assignedAtMs,
      assignedByUserId: userSubscriptionBindings.assignedByUserId,
      expiresAtMs: userSubscriptionBindings.expiresAtMs,
      revokedAtMs: userSubscriptionBindings.revokedAtMs,
    })
    .from(userSubscriptionBindings)
    .innerJoin(
      subscriptionPlans,
      eq(subscriptionPlans.id, userSubscriptionBindings.planId),
    )
    .where(eq(userSubscriptionBindings.userId, userId))
    .orderBy(sql`${userSubscriptionBindings.assignedAtMs} DESC`);
}

export async function assignSubscription(params: {
  db: ApiDb;
  userId: string;
  planId: string;
  source: "payment" | "admin_grant" | "trial" | "enterprise_contract";
  assignedByUserId: string | null;
  assignedAtMs: number;
  expiresAtMs: number | null;
}): Promise<
  | { kind: "unchanged"; subscriptionId: string }
  | { kind: "assigned"; subscriptionId: string }
> {
  const current = await params.db
    .select({
      id: userSubscriptionBindings.id,
      planId: userSubscriptionBindings.planId,
      expiresAtMs: userSubscriptionBindings.expiresAtMs,
    })
    .from(userSubscriptionBindings)
    .where(
      and(
        eq(userSubscriptionBindings.userId, params.userId),
        eq(userSubscriptionBindings.status, "active"),
      ),
    )
    .limit(1)
    .get();

  const currentHasExpired =
    current?.expiresAtMs !== null &&
    current?.expiresAtMs !== undefined &&
    current.expiresAtMs <= params.assignedAtMs;

  if (current?.planId === params.planId && !currentHasExpired) {
    return { kind: "unchanged", subscriptionId: current.id };
  }

  const subscriptionId = uuidv7();
  const statements = [];

  if (current) {
    statements.push(
      params.db
        .update(userSubscriptionBindings)
        .set({
          status: "revoked",
          revokedAtMs: params.assignedAtMs,
        })
        .where(
          and(
            eq(userSubscriptionBindings.id, current.id),
            eq(userSubscriptionBindings.status, "active"),
          ),
        ),
    );
  }

  statements.push(
    params.db.insert(userSubscriptionBindings).values({
      id: subscriptionId,
      userId: params.userId,
      planId: params.planId,
      status: "active",
      source: params.source,
      assignedAtMs: params.assignedAtMs,
      assignedByUserId: params.assignedByUserId,
      expiresAtMs: params.expiresAtMs,
      revokedAtMs: null,
    }),
  );

  await params.db.batch(
    statements as [(typeof statements)[0], ...typeof statements],
  );

  return { kind: "assigned", subscriptionId };
}

export async function revokeSubscription(params: {
  db: ApiDb;
  subscriptionId: string;
  revokedAtMs: number;
}): Promise<boolean> {
  const updated = await params.db
    .update(userSubscriptionBindings)
    .set({
      status: "revoked",
      revokedAtMs: params.revokedAtMs,
    })
    .where(
      and(
        eq(userSubscriptionBindings.id, params.subscriptionId),
        eq(userSubscriptionBindings.status, "active"),
        isNull(userSubscriptionBindings.revokedAtMs),
      ),
    )
    .returning({ id: userSubscriptionBindings.id });

  return updated.length === 1;
}
