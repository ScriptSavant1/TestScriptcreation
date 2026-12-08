/** The two warnings of the Download step: a data file with one row, requests that failed when recorded. */
"use strict";
const { oneRowFiles, failedRequests } = require("../../src/web/public/portal/studio-testdata.js");

const fileOf = (p) => p.file || "collection_data";
const used = (e) => !e.filtered;
const req = (id, status, extra) => Object.assign({ id, status, method: "GET", url: "https://shop.example.com/a" + id }, extra);

test("a data file has one row until one of its parameters has more", () => {
  expect(oneRowFiles([], fileOf)).toEqual({ one: [], all: 0 });
  expect(oneRowFiles([{}, { rows: ["a"] }], fileOf)).toEqual({ one: ["collection_data"], all: 1 });
  expect(oneRowFiles([{}, { rows: ["a", "b"] }, { file: "cards" }], fileOf)).toEqual({ one: ["cards"], all: 2 });
});

test("4xx and 5xx in the script are listed; left-out requests and markers are not", () => {
  const list = [req(1, 200), req(2, 404), req(3, 500, { filtered: true }), { isMarker: true, status: 500 }, req(4, 503), req(5, 302), req(6, 0)];
  expect(failedRequests(list, used).map((e) => e.id)).toEqual([2, 4]);
});

test("a sign-in challenge answered on a later try is not a failure", () => {
  const url = "https://shop.example.com/me";
  expect(failedRequests([req(1, 401, { url }), req(2, 200, { url })], used)).toEqual([]);
  expect(failedRequests([req(1, 200, { url }), req(2, 401, { url })], used).map((e) => e.id)).toEqual([2]);
});
