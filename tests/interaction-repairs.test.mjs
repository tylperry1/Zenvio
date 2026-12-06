import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (file) => fs.readFileSync(file, "utf8");

const gelato = read("src/components/admin-gelato.tsx");
const suppliers = read("src/components/admin-suppliers.tsx");
const team = read("src/components/admin-team.tsx");
const users = read("src/components/admin-users-activity.tsx");
const inbox = read("src/components/inbox-center.tsx");
const visitor = read("src/components/visitor-support.tsx");
const nfc = read("src/components/nfc-studio.tsx");
const marketing = read("src/components/marketing-center.tsx");
const profile = read("src/components/public-profile-actions.tsx");
const support = read("src/components/platform-support.tsx");
const calendar = read("src/components/calendar-center.tsx");
const address = read("src/components/address-autocomplete.tsx");
const onboarding = read("src/components/onboarding.tsx");
const billing = read("src/components/admin-billing-center.tsx");

test("coupon creation sends one idempotent request and reports Stripe's answer", () => {
  assert.match(billing, /action: "coupon"/);
  assert.match(billing, /operationId: crypto\.randomUUID\(\)/);
  assert.match(billing, /discountType,\s*percent:/);
  assert.match(billing, /amountOffCents:/);
  assert.match(billing, /durationInMonths:/);
  assert.match(billing, /maxRedemptions:/);
  assert.match(billing, /redeemBy:/);
  assert.match(billing, /firstTimeTransaction:/);
  assert.match(billing, /if \(!r\.ok\) throw Error\(d\.error \|\| "Billing operation failed\."\)/);
  assert.match(billing, /if \(sending\.current\) return;/);
  assert.match(billing, /sending\.current = false;/);
  assert.match(billing, /setMessage\(d\.message \|\| "Billing operation completed\."\)/);
  assert.match(billing, /await load\(\)/);
  assert.match(billing, /aria-busy=\{busy\}/);
  assert.match(billing, /\(error \|\| message\) && \(\s*<Notice tone=\{error \? "danger" : "success"\}>/);
  assert.match(billing, /busy \? "Creating…" : "Create & sync to Stripe"/);
});

test("Gelato product and order drawers keep errors local and allow retry", () => {
  assert.match(gelato, /onError\?: \(message: string\) => void/);
  assert.match(gelato, /onError\?\.\(message\)/);
  assert.match(gelato, /setLocalNotice\(msg\)/);
  assert.match(gelato, /const \[loadErr, setLoadErr\]/);
  assert.match(gelato, /Could not load order\./);
  assert.match(gelato, /Order unavailable/);
  assert.match(gelato, /Retrying…/);
  assert.match(gelato, /const \[submitting, setSubmitting\] = useState\(false\)/);
  assert.match(gelato, /if \(submitting\) return null/);
  assert.match(gelato, /await load\(payload\.action === "product_update"\)/);
  assert.match(gelato, /setD\(null\)/);
  assert.match(gelato, /aria-busy=\{submitting \|\| !!busy\}/);
  assert.match(gelato, /<VariantRetailForm/);
  assert.match(gelato, /Retail price could not be saved\./);
});

test("retry and feedback paths stay visible after a failed action", () => {
  assert.match(marketing, /shareFeedback/);
  assert.match(marketing, /<Notice tone=\{shareFeedback\.tone\}>/);
  assert.match(nfc, /pendingViewNotice/);
  assert.match(support, /<Availability[\s\S]{0,300}error &&[\s\S]{0,500}sp-layout/);
  assert.match(address, /setMessage\(d\.message \|\| ""\)/);
  assert.match(inbox, /deletingTemplate/);
});

test("Gelato live fulfillment shows the server error inside the confirmation drawer", () => {
  assert.match(gelato, /const \[liveErr, setLiveErr\]/);
  assert.match(gelato, /setLiveErr\(""\)/);
  assert.match(gelato, /setLiveErr\)\) setLive\(false\)/);
  assert.match(gelato, /liveErr && <Notice tone="danger">/);
  assert.match(gelato, /Enabling…/);
});

test("supplier drawer actions surface save failures without losing the drawer", () => {
  assert.match(suppliers, /act\(payload, success, setErr\)/);
  assert.match(suppliers, /onError\?: \(message: string\) => void/);
  assert.match(suppliers, /setErr\(""\)/);
  assert.match(suppliers, /sticky[\s\S]{0,180}localNotice/);
  assert.match(suppliers, /if \(result\) setLocalNotice\(success\)/);
  assert.match(suppliers, /onCreated=\{\(\) => \{[\s\S]{0,80}setOpenId\(null\)/);
  assert.match(suppliers, /Supplier details saved\./);
});

test("team invite and removal modals show errors and preserve input", () => {
  assert.match(team, /modalError/);
  assert.match(team, /removeError/);
  assert.match(team, /setModalError,/);
  assert.match(team, /setRemoveError\)/);
  assert.match(team, /role="alert">\{modalError\}/);
  assert.match(team, /role="alert">\{removeError\}/);
  assert.match(team, /Removing…/);
});

test("users & activity exports through a checked response and keeps revoke errors in the modal", () => {
  assert.match(users, /async function exportCsv\(\)/);
  assert.match(users, /if \(!r\.ok\)[\s\S]{0,600}throw new Error\(message\)/);
  assert.match(users, /URL\.createObjectURL\(blob\)/);
  assert.match(users, /URL\.revokeObjectURL\(url\)/);
  assert.match(users, /User CSV exported\./);
  assert.match(users, /setRevokeError\(e instanceof Error/);
  assert.match(users, /revokeError && <Notice tone="danger">/);
});

test("inbox template deletion reports a failure instead of silently clearing", () => {
  assert.match(inbox, /action: "template-delete"/);
  assert.match(inbox, /catch \(err\)[\s\S]{0,160}notify\([\s\S]{0,80}true\)/);
  assert.match(inbox, /Couldn’t delete template\./);
});

test("visitor new-conversation action is guarded and visibly fails", () => {
  assert.match(visitor, /Couldn’t start a new conversation\./);
  assert.match(visitor, /disabled=\{busy\}/);
  assert.match(visitor, /setBusy\(true\)/);
  assert.match(visitor, /finally \{\s*setBusy\(false\)/);
});

test("NFC copy and tag registration report real success and failure", () => {
  assert.match(nfc, /await navigator\.clipboard\.writeText\(r\.value\)/);
  assert.match(nfc, /URL copied\./);
  assert.match(nfc, /Couldn’t copy the URL\./);
  assert.match(nfc, /Couldn’t save the tag\./);
  assert.match(nfc, /Saving…/);
  assert.match(nfc, /disabled=\{busy\}/);
});

test("marketing copy failures are visible for links, codes and review links", () => {
  assert.match(marketing, /const \[copyError, setCopyError\]/);
  assert.match(marketing, /Couldn’t copy automatically\. Select the link and copy it\./);
  assert.match(marketing, /onResult=\{\(result, message\)/);
  assert.match(marketing, /result === "unavailable"[\s\S]{0,140}setCopyError/);
  assert.match(marketing, /copyError && \([\s\S]{0,120}<Notice tone="danger">/);
});

test("public profile share and copy always give feedback, including cancel and clipboard failure", () => {
  assert.match(profile, /async function copyProfileLink\(success: string\)/);
  assert.match(profile, /error\.name === "AbortError"/);
  assert.match(profile, /Sharing isn’t available here\./);
  assert.match(profile, /role="status"/);
  assert.match(profile, /aria-live="polite"/);
  assert.match(profile, /Profile link copied\./);
});

test("support ticket loading shows an error and a working retry", () => {
  assert.match(support, /const \[error, setError\] = useState\(""\)/);
  assert.match(support, /We couldn’t load your conversations\./);
  assert.match(support, /error && \([\s\S]{0,140}<Notice tone="danger">/);
  assert.match(support, /onClick=\{\(\) => void load\(\)\}/);
  assert.match(support, /!data && !error \?/);
});

test("calendar filter failures are non-blocking and retryable", () => {
  assert.match(calendar, /\[filterError, setFilterError\] = useState/);
  assert.match(calendar, /filterRetry/);
  assert.match(calendar, /Teams couldn’t be loaded\./);
  assert.match(calendar, /Workspace details couldn’t be loaded\./);
  assert.match(calendar, /Retry filters/);
});

test("address validation warns instead of silently accepting an unchecked address", () => {
  assert.match(address, /Address couldn’t be validated: \$\{d\.error\}/);
  assert.match(address, /Address couldn’t be validated\. Check the details before saving\./);
  assert.match(address, /latestStreet\.current !== next\.street/);
});

test("onboarding calendar detection reports stale status and offers retry", () => {
  assert.match(onboarding, /const \[calendarError, setCalendarError\]/);
  assert.match(onboarding, /const \[calendarRetry, setCalendarRetry\]/);
  assert.match(onboarding, /Calendar setup status may be stale\./);
  assert.match(onboarding, /setCalendarRetry\(\(n\) => n \+ 1\)/);
});
