import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { prisma } from "@/lib/db";

type LoginThrottleState = {
  count: number;
  firstAttemptAt: number;
  blockedUntil: number | null;
};

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const LOGIN_BLOCK_MS = 15 * 60 * 1000;
const loginThrottle = new Map<string, LoginThrottleState>();

function getRequestHeader(req: unknown, header: string): string | undefined {
  const headers = (req as { headers?: Record<string, string | string[] | undefined> })?.headers;
  if (!headers) return undefined;
  const value = headers[header];
  if (!value) return undefined;
  return Array.isArray(value) ? value[0] : value;
}

function getLoginThrottleKey(email: string, req: unknown): string {
  const xff = getRequestHeader(req, "x-forwarded-for");
  const ip = xff?.split(",")[0]?.trim() || getRequestHeader(req, "x-real-ip") || "unknown";
  return `${email.toLowerCase()}|${ip}`;
}

function isLoginBlocked(key: string, now: number): boolean {
  const state = loginThrottle.get(key);
  if (!state) return false;
  if (state.blockedUntil && state.blockedUntil > now) return true;
  if (state.blockedUntil && state.blockedUntil <= now) {
    loginThrottle.delete(key);
    return false;
  }
  if (now - state.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginThrottle.delete(key);
    return false;
  }
  return false;
}

function registerFailedLogin(key: string, now: number) {
  const current = loginThrottle.get(key);
  if (!current || now - current.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginThrottle.set(key, {
      count: 1,
      firstAttemptAt: now,
      blockedUntil: null,
    });
    return;
  }

  const nextCount = current.count + 1;
  if (nextCount >= LOGIN_MAX_ATTEMPTS) {
    loginThrottle.set(key, {
      count: nextCount,
      firstAttemptAt: current.firstAttemptAt,
      blockedUntil: now + LOGIN_BLOCK_MS,
    });
    return;
  }

  loginThrottle.set(key, {
    ...current,
    count: nextCount,
  });
}

function clearFailedLogin(key: string) {
  loginThrottle.delete(key);
}

export function authOptions(): NextAuthOptions {
  return {
    providers: [
      CredentialsProvider({
        name: "credentials",
        credentials: {
          email: { label: "Email", type: "email" },
          password: { label: "Password", type: "password" },
        },
        async authorize(credentials, req) {
          if (!credentials?.email || !credentials?.password) return null;
          const normalizedEmail = credentials.email.trim().toLowerCase();
          const now = Date.now();
          const throttleKey = getLoginThrottleKey(normalizedEmail, req);
          if (isLoginBlocked(throttleKey, now)) return null;

          const user = await prisma.user.findFirst({
            where: {
              email: {
                equals: normalizedEmail,
                mode: "insensitive",
              },
            },
            select: { id: true, name: true, email: true, password: true, role: true, workspaceId: true, isActive: true },
          });
          if (!user || !(await compare(credentials.password, user.password))) {
            registerFailedLogin(throttleKey, now);
            return null;
          }
          if (!user.isActive) {
            registerFailedLogin(throttleKey, now);
            return null;
          }
          clearFailedLogin(throttleKey);
          return {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            workspaceId: user.workspaceId ?? null,
            isActive: user.isActive,
          };
        },
      }),
    ],
    callbacks: {
      async jwt({ token, user }) {
        if (user) {
          token.id = (user as any).id;
          token.role = (user as any).role;
          token.workspaceId = (user as any).workspaceId ?? null;
          token.isActive = (user as any).isActive ?? true;
        }
        return token;
      },
      async session({ session, token }) {
        if (session.user) {
          (session.user as any).id = token.id as string;
          (session.user as any).role = token.role as string;
          (session.user as any).workspaceId = token.workspaceId as string | null;
          (session.user as any).isActive = token.isActive as boolean;
        }
        return session;
      },
    },
    pages: { signIn: "/login" },
    session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
    secret: process.env.NEXTAUTH_SECRET,
  };
}

declare module "next-auth" {
  interface User {
    id?: string;
    role?: string;
    workspaceId?: string | null;
    isActive?: boolean;
  }
  interface Session {
    user: User & { id?: string; role?: string; workspaceId?: string | null; isActive?: boolean };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: string;
    workspaceId?: string | null;
    isActive?: boolean;
  }
}
