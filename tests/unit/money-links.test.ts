import test from "node:test";
import assert from "node:assert/strict";
import { CURRENCIES, currencyFor, formatMoney, symbolOf } from "../../src/lib/currency.ts";
import { shopLink } from "../../src/lib/shop-link.ts";

test("prices follow the home city's country", () => {
  assert.equal(currencyFor("Pune, Maharashtra, India"), "INR");
  assert.equal(currencyFor("Lyon, France"), "EUR");
  assert.equal(currencyFor(null), "USD");
  assert.equal(formatMoney(125000, "INR"), "₹1,25,000");
  assert.equal(formatMoney(49.5, "USD"), "$49.50");
  assert.equal(formatMoney(null, "INR"), "—");
  for (const code of CURRENCIES) assert.ok(symbolOf(code), code);
});
test("only web addresses are kept as a shop link", () => {
  for (const wrong of [
    "not a link",
    "notalink",
    "javascript:alert(1)",
    "https://",
    "",
    "a@b",
    "ftp://x.com",
  ])
    assert.equal(shopLink(wrong), null, wrong);
  assert.equal(shopLink(" myntra.com/shirts/1 "), "https://myntra.com/shirts/1");
  assert.equal(shopLink("http://shop.example/a?b=1"), "http://shop.example/a?b=1");
});
