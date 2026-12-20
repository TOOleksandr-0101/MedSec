import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestContext, DEMO_PASSWORD, login, ORIGIN, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestContext();
});

describe("authentication", () => {
  it("logs in and sets a hardened session cookie", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "clinic@medsec.demo", password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ role: "clinic", organization: { type: "clinic" } });
    expect(res.body.data.user.password_hash).toBeUndefined();
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/medsec_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api/);
  });

  it("stores only the SHA-256 of the session token", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "student@medsec.demo", password: DEMO_PASSWORD });
    const token = /medsec_session=([^;]+)/.exec(String(res.headers["set-cookie"]))![1]!;
    const rows = ctx.db.prepare("SELECT token_hash FROM sessions").all() as { token_hash: string }[];
    expect(rows.some((r) => r.token_hash === token)).toBe(false);
    expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("returns the same error for unknown email and wrong password", async () => {
    const a = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "nobody@medsec.demo", password: DEMO_PASSWORD });
    const b = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "clinic@medsec.demo", password: "wrong-password" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it("rate-limits repeated failed logins", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const r = await request(ctx.app)
        .post("/api/auth/login")
        .set("Origin", ORIGIN)
        .send({ email: "clinic@medsec.demo", password: "wrong-password" });
      last = r.status;
    }
    expect(last).toBe(429);
  });

  it("/me requires a session; logout invalidates it server-side", async () => {
    expect((await request(ctx.app).get("/api/auth/me")).status).toBe(401);
    const s = await login(ctx, "student@medsec.demo");
    expect((await s.get("/api/auth/me")).body.data.user.email).toBe("student@medsec.demo");
    expect((await s.post("/api/auth/logout")).status).toBe(204);
    expect((await s.get("/api/auth/me")).status).toBe(401);
  });

  it("expires idle sessions after 60 minutes and absolute sessions after 8 hours", async () => {
    const s = await login(ctx, "student@medsec.demo");
    ctx.advance(61 * 60 * 1000);
    expect((await s.get("/api/auth/me")).status).toBe(401);

    const s2 = await login(ctx, "student@medsec.demo");
    for (let i = 0; i < 9; i++) {
      ctx.advance(55 * 60 * 1000); // stay under the idle limit
      await s2.get("/api/auth/me");
    }
    expect((await s2.get("/api/auth/me")).status).toBe(401);
  });
});

describe("CSRF defences", () => {
  it("rejects state-changing requests without Origin", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "clinic@medsec.demo", password: DEMO_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("rejects a foreign Origin", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: "clinic@medsec.demo", password: DEMO_PASSWORD });
    expect(res.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("rejects non-JSON bodies (HTML form posts)", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .type("form")
      .send("email=clinic@medsec.demo&password=x");
    expect(res.status).toBe(415);
  });

  it("does not reflect foreign origins in CORS headers", async () => {
    const res = await request(ctx.app).get("/api/health").set("Origin", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    const ok = await request(ctx.app).get("/api/health").set("Origin", ORIGIN);
    expect(ok.headers["access-control-allow-origin"]).toBe(ORIGIN);
  });
});

describe("safe errors and headers", () => {
  it("rejects unknown fields and returns a validation envelope", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "clinic@medsec.demo", password: "x", role: "clinic" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.requestId).toBeTruthy();
  });

  it("handles malformed JSON without leaking internals", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.ts|SyntaxError/);
  });

  it("sends no-store and helmet headers, hides x-powered-by", async () => {
    const res = await request(ctx.app).get("/api/health");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("health reports blockchain as unreachable when the service is down", async () => {
    ctx.blockchain.available = false;
    const res = await request(ctx.app).get("/api/health");
    expect(res.body.data.blockchain).toEqual({ reachable: false, mode: null, network: null });
  });
});
