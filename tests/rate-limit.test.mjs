// The burst limiter must not believe a header the client writes.
//
// `X-Forwarded-For` is set by whoever sends the request, so trusting it by default let
// one client change its key on every call and never hit the limit. The key is the
// connection's own address unless TRUST_PROXY says a proxy sets the header.
import test from "node:test";
import assert from "node:assert/strict";
import { clientKey, limit } from "../dist/api/_lib/rate-limit.js";

function fakeRequest(remoteAddress, forwardedFor) {
  const headers = {};
  if (forwardedFor !== undefined) headers["x-forwarded-for"] = forwardedFor;
  return { headers, socket: { remoteAddress } };
}

test("the key is the connection address, not the forwarded header", () => {
  const first = clientKey(fakeRequest("10.0.0.5", "203.0.113.9"));
  const second = clientKey(fakeRequest("10.0.0.5", "198.51.100.7"));
  assert.equal(first, "10.0.0.5");
  assert.equal(second, "10.0.0.5");
  assert.equal(first, second);
});

test("the key ignores a forwarded header even when it is an array", () => {
  assert.equal(clientKey(fakeRequest("10.0.0.6", ["203.0.113.9", "198.51.100.7"])), "10.0.0.6");
});

test("TRUST_PROXY moves the key to the first hop the proxy reports", () => {
  const previous = process.env.TRUST_PROXY;
  process.env.TRUST_PROXY = "true";
  try {
    assert.equal(clientKey(fakeRequest("10.0.0.7", "203.0.113.9, 10.0.0.7")), "203.0.113.9");
    assert.equal(clientKey(fakeRequest("10.0.0.7", "")), "10.0.0.7");
  } finally {
    if (previous === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previous;
  }
});

test("a spoofed X-Forwarded-For does not get past the limit", () => {
  const route = `test-spoof-${Date.now()}`;
  const options = { max: 3, windowMs: 60_000 };
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    limit(fakeRequest("198.18.0.1", `10.1.1.${attempt}`), route, options);
  }
  assert.throws(
    () => limit(fakeRequest("198.18.0.1", "10.1.1.4"), route, options),
    (error) => error.status === 429,
    "the fourth attempt from one address must be limited even with a fresh header"
  );
});

test("a different address keeps its own budget", () => {
  const route = `test-separate-${Date.now()}`;
  const options = { max: 2, windowMs: 60_000 };
  limit(fakeRequest("198.18.0.2", undefined), route, options);
  limit(fakeRequest("198.18.0.2", undefined), route, options);
  assert.throws(() => limit(fakeRequest("198.18.0.2", undefined), route, options));
  // A second address is not punished for the first one's traffic.
  limit(fakeRequest("198.18.0.3", undefined), route, options);
});
