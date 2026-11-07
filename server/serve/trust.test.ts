import { describe, expect, test } from "bun:test";
import { isLoopbackHost, makeToken, refuse, TOKEN_HEADER } from "./trust";

const req = (host: string | null, token?: string) => {
  const headers = new Headers();
  if (host !== null) headers.set("host", host);
  if (token !== undefined) headers.set(TOKEN_HEADER, token);
  return new Request("http://x/", { headers });
};

describe("trust", () => {
  test("a token is random and long", () => {
    expect(makeToken()).not.toBe(makeToken());
    expect(makeToken().length).toBeGreaterThanOrEqual(32);
  });

  test("only loopback names pass, with or without a port", () => {
    for (const host of ["localhost", "localhost:4000", "127.0.0.1:1", "[::1]:80", "LOCALHOST"]) {
      expect(isLoopbackHost(host)).toBe(true);
    }
    for (const host of ["evil.example", "localhost.evil.example", "127.0.0.1.evil.example", null]) {
      expect(isLoopbackHost(host)).toBe(false);
    }
  });

  test("a foreign Host is refused for a read too", () => {
    expect(refuse(req("evil.example"), "t", false)?.status).toBe(403);
  });

  test("a read from loopback needs no token", () => {
    expect(refuse(req("localhost:4000"), "t", false)).toBeUndefined();
  });

  test("a write needs the exact token", () => {
    expect(refuse(req("localhost"), "t", true)?.status).toBe(403);
    expect(refuse(req("localhost", "u"), "t", true)?.status).toBe(403);
    expect(refuse(req("localhost", "tt"), "t", true)?.status).toBe(403);
    expect(refuse(req("localhost", "t"), "t", true)).toBeUndefined();
  });

  test("a write with the token and a foreign Host is refused", () => {
    expect(refuse(req("evil.example", "t"), "t", true)?.status).toBe(403);
  });
});
