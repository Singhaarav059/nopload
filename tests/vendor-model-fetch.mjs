import test from "node:test";
import assert from "node:assert/strict";
import { fetchModel } from "../scripts/vendor-model-fetch.mjs";
const response = (status, hint) => new Response(null, { status, headers: hint === undefined ? {} : { "Retry-After": hint } });
const run = async (...responses) => {
  const waits = [];
  let calls = 0;
  try {
    const ret = await fetchModel("https://example.test/synthetic", {
      request: async () => responses[calls++],
      sleep: async ms => { waits.push(ms); },
      now: () => 0,
    });
    return { waits, calls, status: ret.status };
  } catch (err) { return { waits, calls, error: err.message }; }
};
test("retry 429 and temporary gateway failure, then return the exact response", async () => {
  assert.deepEqual(await run(response(429,"4"),response(503),response(200)),{ waits:[4000,2000],calls:3,status:200 });
});
test("stop after two retries", async () => {
  assert.deepEqual(await run(response(429),response(429),response(429)),{ waits:[1000,2000],calls:3,error:"HTTP 429" });
});
test("do not retry permanent errors or long server pauses", async () => {
  assert.deepEqual(await run(response(404)),{ waits:[],calls:1,error:"HTTP 404" });
  assert.deepEqual(await run(response(429,"16")),{ waits:[],calls:1,error:"HTTP 429 (retry later)" });
});
test("honor a bounded server-date hint", async () => {
  assert.deepEqual(await run(response(429,"Thu, 01 Jan 1970 00:00:08 GMT"),response(200)),{ waits:[8000],calls:2,status:200 });
});
test("cancel every rejected response body and do not retry transport exceptions", async () => {
  let rejected = 0, calls = 0;
  const failure = status => ({ ok:false, status, headers:new Headers(), body:{ cancel:async()=>{rejected++;} } });
  await assert.rejects(fetchModel("https://example.test/synthetic", {
    request:async()=>failure(++calls < 3 ? 503 : 404),
    sleep:async()=>{},
  }), /HTTP 404/);
  assert.equal(rejected,3);
  calls=0;
  await assert.rejects(fetchModel("https://example.test/synthetic", {
    request:async()=>{calls++;throw new TypeError("transport");},
    sleep:async()=>assert.fail("transport is not retried"),
  }), /transport/);
  assert.equal(calls,1);
});
