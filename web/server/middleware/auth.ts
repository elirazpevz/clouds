import { verifyToken } from "@clerk/backend";
import type { Context, Next } from "hono";

export interface AppVariables {
  userId: string;
}

export function getAuthMode(): "clerk" | "local-dev" {
  return process.env.CLERK_SECRET_KEY?.trim() ? "clerk" : "local-dev";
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
