import test from "node:test";
import assert from "node:assert/strict";
import { isReturnUrl } from "../lib/jira-auth.js";

test("isReturnUrl: 허용 출처만", () => {
  for (const v of ["https://recon.intekplus.dev/worksops", "https://xnotes.intekplus.dev/worksops?a=1"]) assert.equal(isReturnUrl(v), true, v);
  for (const v of ["https://evil.example", "javascript:alert(1)", "//evil.com", "https://recon.intekplus.dev.evil.com/", "https://recon.intekplus.dev@evil.com/", "http://recon.intekplus.dev/", "https://recon.intekplus.dev/\\evil", "https://recon.intekplus.dev/a\nb", "https://recon.intekplus.dev/" + "a".repeat(300), "", null]) assert.equal(isReturnUrl(v), false, String(v));
});
