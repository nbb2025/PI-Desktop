import { randomUUID } from "node:crypto";
import { IAGENT_ORIGIN } from "@pi-desktop/shared";
import { validId } from "./catalog.ts";

export type IagentHostCall = <T>(method: string, params?: unknown) => Promise<T>;

export type IagentSession = {
  user: { id: number; email: string };
  access: string;
  refresh?: string;
  expiresAt: number;
  expired?: boolean;
};

type AuthResponse = {
  user?: IagentSession["user"];
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  requires_2fa?: boolean;
  temp_token?: string;
};

type RequestMethod = "GET" | "POST" | "PUT" | "DELETE";
type ErrorEnvelope = { code?: unknown; reason?: unknown; message?: unknown };

const sensitiveFields = ["password", "refresh_token", "temp_token", "totp_code", "email_code", "setup_token", "code"];

function cleanErrorText(value: unknown, secrets: readonly string[]): string | undefined {
  if (typeof value !== "string") return undefined;
  let cleaned = value;
  for (const secret of secrets) cleaned = cleaned.replaceAll(secret, "[redacted]");
  return cleaned
    .replace(/\bBearer\s+[^\s,;"']+/gi, "Bearer [redacted]")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280) || undefined;
}

export class IagentHttpError extends Error {
  readonly status: number;
  readonly apiCode?: string;
  readonly data: { status: number; errorCode?: string; apiCode?: string };

  constructor(status: number, payload?: ErrorEnvelope | null, secrets: readonly string[] = []) {
    const apiCode = [payload?.reason, payload?.code]
      .map((value) => cleanErrorText(value, secrets))
      .find((value) => value && /^[a-z\d][a-z\d_.-]{0,79}$/i.test(value));
    super(cleanErrorText(payload?.message, secrets) ?? (
      status >= 200 && status < 300 ? "iAgent request was rejected" : `iAgent request failed (HTTP ${status})`
    ));
    this.status = status;
    this.apiCode = apiCode;
    this.data = { status, ...(apiCode && { errorCode: apiCode, apiCode }) };
  }
}

const sessionRef = "iagent:desktop:session";

export class IagentAccount {
  private readonly call: IagentHostCall;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly language: () => string;
  private readonly onInvalidate?: (session: IagentSession) => Promise<void> | void;
  private revoking?: IagentSession;
  private stored?: IagentSession;
  private loaded?: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();
  private challenge?: { id: string; token: string; expiresAt: number };

  constructor(options: {
    call: IagentHostCall; fetchImpl?: typeof fetch; now?: () => number; language: () => string;
    onInvalidate?: (session: IagentSession) => Promise<void> | void;
  }) {
    this.call = options.call;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.now = options.now ?? Date.now;
    this.language = options.language;
    this.onInvalidate = options.onInvalidate;
  }

  async session(): Promise<IagentSession | undefined> {
    if (!this.loaded) {
      this.loaded = this.call<{ value?: string }>("secrets.getForRuntime", { secretRef: sessionRef }).then(({ value }) => {
        if (!value) return;
        const saved = JSON.parse(value) as IagentSession;
        if (validId(saved?.user?.id) && typeof saved.user.email === "string" &&
          typeof saved.access === "string" && saved.access && Number.isFinite(saved.expiresAt) &&
          (saved.refresh === undefined || typeof saved.refresh === "string")) {
          this.stored = { ...saved, user: { id: saved.user.id, email: saved.user.email } };
        }
      }).catch((error: unknown) => {
        this.loaded = undefined;
        throw error;
      });
    }
    await this.loaded;
    return this.stored;
  }

  assertSession(session: IagentSession) {
    if (this.stored !== session || session.expired || this.revoking === session) throw new Error("iAgent account changed or expired");
  }

  login(email: unknown, password: unknown) {
    return this.exclusive(async () => {
      const session = await this.session();
      if (session && (!session.expired || this.revoking === session)) throw new Error("Disconnect the active iAgent account first");
      if (typeof email !== "string" || !email.trim() || email.length > 320 ||
        typeof password !== "string" || !password || password.length > 4096) throw new Error("Invalid iAgent credentials");
      this.challenge = undefined;
      const result = await this.request<AuthResponse>("/api/v1/auth/login", { body: { email: email.trim(), password } });
      if (result.requires_2fa) {
        if (!result.temp_token) throw new Error("Invalid iAgent verification challenge");
        const id = randomUUID();
        this.challenge = { id, token: result.temp_token, expiresAt: this.now() + 5 * 60_000 };
        return { requiresTwoFactor: true as const, challengeId: id };
      }
      if (session) await this.onInvalidate?.(session);
      await this.save(this.authResponse(result));
      return { requiresTwoFactor: false as const };
    });
  }

  confirm(challengeId: unknown, code: unknown) {
    return this.exclusive(async () => {
      const challenge = this.challenge;
      if (!challenge || challenge.id !== challengeId || challenge.expiresAt <= this.now()) {
        throw new IagentHttpError(400, { reason: "TOTP_CHALLENGE_EXPIRED", message: "Invalid iAgent verification request" });
      }
      if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) throw new Error("Invalid iAgent verification request");
      const result = await this.request<AuthResponse>("/api/v1/auth/login/2fa", {
        body: { temp_token: challenge.token, totp_code: code.trim() },
      });
      const session = await this.session();
      if (session && (!session.expired || this.revoking === session)) throw new Error("Disconnect the active iAgent account first");
      if (session) await this.onInvalidate?.(session);
      await this.save(this.authResponse(result));
      this.challenge = undefined;
    });
  }

  async logout() {
    const session = await this.session();
    if (session && this.revoking === session) throw new Error("iAgent sign-out is in progress");
    this.revoking = session;
    try {
      // Revoke admission before entering the credential queue. A remote turn
      // waiting for credential refresh can then settle without a lock cycle.
      if (session) await this.onInvalidate?.(session);
      await this.exclusive(async () => {
        if (this.stored !== session) throw new Error("iAgent account changed during sign-out");
        await this.call("secrets.delete", { secretRef: sessionRef });
        this.stored = undefined;
        this.challenge = undefined;
        if (session?.refresh) {
          void this.request("/api/v1/auth/logout", { body: { refresh_token: session.refresh } }).catch(() => undefined);
        }
      });
    } finally {
      if (this.revoking === session) this.revoking = undefined;
    }
  }

  catalog(force: boolean) {
    return this.request<unknown>(`/site-api/models${force ? "?refresh=1" : ""}`, { envelope: false });
  }

  publicChannels(force: boolean) {
    return this.request<unknown>(`/site-api/channels${force ? "?refresh=1" : ""}`, { envelope: false });
  }

  async authenticated<T>(
    session: IagentSession, path: string, body?: unknown, idempotencyKey?: string, method?: RequestMethod,
  ): Promise<T> {
    const access = await this.access(session);
    this.assertSession(session);
    const options = { body, idempotencyKey, method, refreshToken: session.refresh };
    let result: T;
    try {
      result = await this.request<T>(path, { ...options, token: access });
    } catch (error) {
      if (!(error instanceof IagentHttpError) || error.status !== 401) throw error;
      const renewed = await this.access(session, access);
      this.assertSession(session);
      result = await this.request<T>(path, { ...options, token: renewed, refreshToken: session.refresh });
    }
    this.assertSession(session);
    return result;
  }

  private authResponse(result: AuthResponse, original?: IagentSession): IagentSession {
    const user = result.user ?? original?.user;
    if (!user || !validId(user.id) || typeof user.email !== "string" ||
      original && original.user.id !== user.id ||
      typeof result.access_token !== "string" || !result.access_token ||
      result.refresh_token != null && typeof result.refresh_token !== "string") throw new Error("Invalid iAgent session response");
    const expiresIn = validId(result.expires_in) ? result.expires_in : 3600;
    return {
      user: { id: user.id, email: user.email },
      access: result.access_token, refresh: result.refresh_token ?? original?.refresh,
      expiresAt: this.now() + expiresIn * 1000,
    };
  }

  private async save(session: IagentSession, current?: IagentSession) {
    await this.call("secrets.set", { secretRef: sessionRef, value: JSON.stringify(session) });
    if (current) Object.assign(current, session);
    else this.stored = session;
  }

  private access(session: IagentSession, rejected?: string) {
    this.assertSession(session);
    if (session.access !== rejected && session.expiresAt - this.now() > 60_000) return Promise.resolve(session.access);
    return this.exclusive(async () => {
      this.assertSession(session);
      if (session.access !== rejected && session.expiresAt - this.now() > 60_000) return session.access;
      if (!session.refresh) {
        if (!rejected && session.expiresAt > this.now()) return session.access;
        this.markExpired(session);
        throw new Error("iAgent session expired");
      }
      try {
        const result = await this.request<AuthResponse>("/api/v1/auth/refresh", {
          body: { refresh_token: session.refresh },
        });
        this.assertSession(session);
        await this.save(this.authResponse(result, session), session);
        return session.access;
      } catch (error) {
        if (session.expiresAt <= this.now() || (error instanceof IagentHttpError && [400, 401, 403].includes(error.status))) {
          this.markExpired(session);
        }
        throw error;
      }
    });
  }

  private markExpired(session: IagentSession) {
    if (session.expired) return;
    // The callback cuts off local admission synchronously. Its network and
    // queue cleanup must never wait on the account lock held by this refresh.
    try {
      void Promise.resolve(this.onInvalidate?.(session)).catch(() => undefined);
    } finally {
      session.expired = true;
    }
  }

  private exclusive<T>(action: () => Promise<T>): Promise<T> {
    const pending = this.queue.then(action);
    this.queue = pending.catch(() => undefined);
    return pending;
  }

  private async request<T>(path: string, options: {
    envelope?: boolean; token?: string; refreshToken?: string; body?: unknown; idempotencyKey?: string; method?: RequestMethod;
  } = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", "Accept-Language": this.language() };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
    const response = await this.fetchImpl(`${IAGENT_ORIGIN}${path}`, {
      headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (!response.ok) throw new IagentHttpError(response.status);
      throw new Error("Invalid iAgent JSON response");
    }
    if (response.ok && options.envelope === false) return payload as T;
    const envelope = payload as (ErrorEnvelope & { data?: T }) | null;
    if (!response.ok || envelope?.code !== 0) {
      const body = options.body as Record<string, unknown> | undefined;
      const secrets = [options.token, options.refreshToken, ...sensitiveFields.map((field) => body?.[field])]
        .filter((value): value is string => typeof value === "string" && value.length > 0);
      throw new IagentHttpError(response.status, envelope, secrets);
    }
    return envelope.data as T;
  }
}
