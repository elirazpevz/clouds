import { createClerkClient, verifyToken } from "@clerk/backend";
import type { Context, Next } from "hono";

export interface AppVariables {
  userId: string;
}

const ADMIN_CACHE_TTL_MS = 60_000;
const adminCache = new Map<string, { value: boolean; expiresAt: number }>();

let cachedClerkClient: ReturnType<typeof createClerkClient> | null = null;
let cachedClerkKey: string | null = null;

function getClerkClient() {
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!secretKey) return null;
  if (!cachedClerkClient || cachedClerkKey !== secretKey) {
    cachedClerkClient = createClerkClient({ secretKey });
    cachedClerkKey = secretKey;
  }
  return cachedClerkClient;
}

function parseCsvSet(raw: string | undefined, lowercase = false): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => (lowercase ? s.trim().toLowerCase() : s.trim()))
      .filter(Boolean)
  );
}

export function getAuthMode(): "clerk" | "local-dev" {
  return process.env.CLERK_SECRET_KEY?.trim() ? "clerk" : "local-dev";
}

export async function isAdminUser(userId: string): Promise<boolean> {
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!secretKey && process.env.NODE_ENV !== "production" && userId === "local-dev-user") {
    return true;
  }

  const adminIds = parseCsvSet(process.env.ADMIN_USER_IDS, false);
  if (adminIds.has(userId)) return true;

  const cached = adminCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const clerk = getClerkClient();
  if (!clerk) return false;

  const adminEmails = parseCsvSet(process.env.ADMIN_EMAILS, true);
  let allowed = false;
  try {
    const user = await clerk.users.getUser(userId);
    const meta = user.publicMetadata as Record<string, unknown> | undefined;
    if (meta?.role === "admin") {
      allowed = true;
    } else if (adminEmails.size > 0) {
      allowed = user.emailAddresses.some((ea) =>
        adminEmails.has(ea.emailAddress.trim().toLowerCase())
      );
    }
  } catch {
    return false;
  }

  adminCache.set(userId, { value: allowed, expiresAt: Date.now() + ADMIN_CACHE_TTL_MS });
  return allowed;
}

export async function listClerkUserCreatedTimestamps(): Promise<number[] | null> {
  const clerk = getClerkClient();
  if (!clerk) return null;

  try {
    const timestamps: number[] = [];
    const limit = 500;
    let offset = 0;
    const maxUsers = 2000;

    while (offset < maxUsers) {
      const page = await clerk.users.getUserList({ limit, offset });
      const items = page.data ?? [];
      for (const u of items) {
        if (typeof u.createdAt === "number" && Number.isFinite(u.createdAt)) {
          timestamps.push(u.createdAt);
        }
      }
      if (items.length < limit) break;
      offset += limit;
    }
    return timestamps;
  } catch {
    return null;
  }
}

export async function requireAuth(c: Context<{ Variables: AppVariables }>, next: Next) {
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();

  if (!secretKey) {
    if (process.env.NODE_ENV === "production") {
      return c.json({ error: "Server auth misconfigured: CLERK_SECRET_KEY missing." }, 500);
    }
    c.set("userId", "local-dev-user");
    return next();
  }

  const authHeader = c.req.header("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return c.json({ error: "Authentication required." }, 401);
  }

  try {
    const payload = await verifyToken(token, { secretKey });
    if (!payload.sub) {
      return c.json({ error: "Invalid session token." }, 401);
    }
    c.set("userId", payload.sub);
    return next();
  } catch {
    return c.json({ error: "Invalid or expired Clerk session token." }, 401);
  }
}

export async function requireAdmin(c: Context<{ Variables: AppVariables }>, next: Next) {
  const userId = c.get("userId");
  const allowed = await isAdminUser(userId);
  if (!allowed) {
    return c.json({ error: "Admin access required." }, 403);
  }
  return next();
}
