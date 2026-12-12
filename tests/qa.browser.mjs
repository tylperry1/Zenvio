// Isolated CI only: fixture accounts from upgrade.integration.mjs, never production.
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { declineAnalytics } from "./support/analytics-consent.mjs";
const origin="http://localhost:3100";
const browser=await chromium.launch({headless:true});
const errors=[],results=[],apiTimings=[];
fs.mkdirSync("test-results",{recursive:true});
try {
  const guest=await browser.newContext(),member=await browser.newContext(),admin=await browser.newContext();
  for (const context of [guest, member, admin]) await declineAnalytics(context);
  await member.addInitScript(()=>localStorage.setItem("zenvio-link-prompt-skipped","1"));
  for (const [context,email] of [[member,"alice@example.com"],[admin,"owner@example.com"]]) {
    const r=await context.request.post(origin+"/api/auth",{headers:{Origin:origin},data:{action:"sign-in",email,password:"An-isolated-password-123456789!"}});
    assert.equal(r.status(),200,await r.text());
  }
  const pages=[await guest.newPage(),await member.newPage(),await admin.newPage()];
  for(const page of pages)page.on("pageerror",e=>errors.push(e.message));
  const groups=[
    [pages[0],["/","/pricing","/sign-in","/sign-up","/sign-up?ref=qa-partner","/privacy","/terms","/book/demo/discovery-call","/shop/not-a-business","/gift-card","/purchase/complete","/class-cancel","/waitlist-offer"]],
    [pages[1],["/app","/app/calendar","/app/clients","/app/documents","/app/templates","/app/automation","/app/team","/app/payments","/app/billing","/app/referrals","/app/connections","/app/assistant","/app/inbox","/app/jobs","/app/feedback","/app/growth","/app/growth/overview","/app/business-profile","/app/business-profile?section=details","/app/business-profile?section=branding","/app/business-profile?section=digital-card","/app/notifications","/app/support","/app/marketing","/app/smart-cards","/app?view=availability","/app?view=event-types","/app?view=bookings"]],
    [pages[2],["/admin","/admin?view=accounts","/admin/operations","/admin/operations?section=users","/admin/operations?section=pricing","/admin/operations?section=integrations","/admin/operations?section=health","/admin/operations?section=marketplace","/admin/billing","/admin/assistant","/admin/entitlements","/admin/economics","/admin/feedback","/admin/marketplace-tools","/admin/team","/admin/support","/admin/email-preview","/admin/suppliers","/admin/suppliers?view=integrations"]],
  ];
  for(const width of [375,390,768,1024,1440,1920]) {
    for(const [page,routes] of groups) {
      await page.setViewportSize({width,height:1000});
      for(const route of routes){
        const response=await page.goto(origin+route);
        assert.equal(response.status(),200,route);
        console.log(`QA page ${route} at ${width}px`);
        await page.locator("h1").first().waitFor();
        if (route === "/app/referrals") await page.locator(".referrals-hero").waitFor();
        if (route.startsWith("/sign-up?ref=")) await page.locator(".auth-invite-banner").waitFor();
        if(route==="/pricing") {
          // The public page shows the proposed v4 catalog while paid enrollment stays gated.
          assert.equal(await page.getByText("Upcoming plans", {exact:true}).count(), 1);
          assert.equal(await page.getByText(/Paid signup isn’t open yet/).count(), 3);
          assert.ok(await page.getByText("$9.99", {exact:true}).count() >= 1);
          assert.ok(await page.getByText("$19.99", {exact:true}).count() >= 1);
          assert.ok(await page.getByText("$34.99", {exact:true}).count() >= 1);
          const comparison=page.locator("table.ui-table");
          assert.deepEqual(await comparison.getByRole("row",{name:/CRM contacts/}).getByRole("cell").allTextContents(),["100","1,000","10,000","30,000"]);
          assert.deepEqual(await comparison.getByRole("row",{name:/AI credits/}).getByRole("cell").allTextContents(),["0","25","200","500"]);
          assert.deepEqual(await comparison.getByRole("row",{name:/E-sign envelopes/}).getByRole("cell").allTextContents(),["0","5","20","50"]);
          assert.equal(await page.getByText(/Extra-seat charges are also half off/).count(),0);
          const addonSection=page.locator("section.subscription-invoices").filter({has:page.getByRole("heading",{name:"Optional add-ons"})});
          // SMS offers stay out of the public catalog (9 catalog rows, 7 public).
          assert.equal(await addonSection.locator("li").count(), 7);
          await page.screenshot({path:`test-results/pricing-comparison-${width}.png`});
        }
        if(route === "/admin/operations") {
          await page.getByRole("button", {name: "Manage", exact: true}).first().click();
          const dialog = page.getByRole("dialog", {name: "Manage subscription"});
          await dialog.waitFor();
          assert.equal(await dialog.getByRole("button", {name: "Overview", exact:true}).getAttribute("aria-pressed"), "true");
          assert.equal(await dialog.getByRole("button", {name: "Grant access", exact:true}).count(), 0);
          for(const section of ["Overview", "Plan access", "Invoices"]) {
            await dialog.getByRole("button", {name:section, exact:true}).click();
            assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `Billing dialog overflows at ${width}px in ${section}`);
            if(section === "Plan access") {
              await dialog.getByLabel("Access ends", {exact:true}).waitFor();
              await dialog.getByRole("button", {name:"3 months", exact:true}).click();
              assert.ok(await dialog.getByLabel("Access ends", {exact:true}).inputValue());
            }
            await page.screenshot({path:`test-results/admin-billing-${section.replaceAll(" ","-")}-${width}.png`});
          }
          await dialog.getByRole("button", {name:"Done", exact:true}).click();
          await dialog.waitFor({state:"hidden"});
        }
        if(route === "/app/inbox") {
          // Compact filter chips use a navigable button strip (may scroll on narrow widths).
          const filters = page.getByRole("navigation", {name: "Filter conversations"});
          const closed = filters.getByRole("button", {name: "Closed", exact: true});
          await closed.waitFor();
          await closed.click();
          assert.equal(await closed.getAttribute("aria-pressed"), "true");
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
            `Inbox page must not overflow horizontally at ${width}px`,
          );
          await page.screenshot({path: `test-results/inbox-filters-${width}.png`});
        }
        if(route === "/admin/suppliers?view=integrations") {
          const sections = page.getByRole("group", {name: "Gelato sections"});
          const last = sections.getByRole("button", {name: "Sync & logs", exact: true});
          await last.waitFor();
          assert.ok(await sections.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Supplier section controls must fit without sideways scrolling");
          await last.click();
          assert.equal(await last.getAttribute("aria-pressed"), "true");
          await page.screenshot({path: `test-results/supplier-sections-${width}.png`});
        }
        // Wait for client-loaded Business Profile editors before checking overflow.
        if (route === "/app/business-profile?section=details") {
          // Details now has two forms (identity + business street address); target the timezone form.
          const editor = page
            .locator(".bp-hub-editor form")
            .filter({ has: page.locator('input[name="timezone"]') });
          await editor.waitFor({ state: "visible" });
          const savedZone = (await (await member.request.get(origin + "/api/workspace")).json()).profile.timezone || "UTC";
          const selector = editor.getByLabel("Time zone", { exact: true });
          assert.equal(await selector.inputValue(), savedZone, "Business Profile must display the saved timezone, not auto-detect");
          assert.equal(await editor.locator('input[type="hidden"][name="timezone"]').inputValue(), savedZone, "Submitted timezone must match the visible selection");
        }
        if (route === "/app/business-profile?section=branding") {
          // BookingDesign mounts immediately; wait for a control that appears after details load.
          await page.getByRole("button", { name: "Save design", exact: true }).waitFor({ state: "visible" });
        }
        if (route === "/app/business-profile?section=digital-card") {
          // Digital Card hub now deep-links into the Digital Identity Management Center
          // instead of embedding the SmartCards editor (Engagement period lives on /app/identity).
          await page.getByRole("link", { name: "Open Digital Identity" }).waitFor({ state: "visible" });
        }
        // Await fonts/layout, without asserting a synthetic performance target.
        await page.evaluate(()=>document.fonts.ready);
        const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
        const timing=await page.evaluate(()=>{
          const n=performance.getEntriesByType("navigation")[0];
          return n ? {ttfbMs:n.responseStart-n.requestStart,domContentLoadedMs:n.domContentLoadedEventEnd,loadMs:n.loadEventEnd} : null;
        });
        results.push({route,width,status:response.status(),overflow,timing});
        assert(overflow<=1,`${route} at ${width}px overflows ${overflow}px`);
        assert.equal(await page.getByText("Application error",{exact:true}).count(),0,route);
        if(route==="/admin/billing"){
          await page.getByRole("heading",{name:"Billing & catalog",exact:true}).waitFor();
          await page.getByRole("heading",{name:"Billing & revenue",exact:true}).waitFor();
          await page.getByRole("heading",{name:"Catalog ↔ Stripe mapping",exact:true}).waitFor();
          assert.equal(await page.getByRole("button",{name:"Save draft",exact:true}).count(),0,"Billing catalog must not expose a price editor");
        }
        if(route === "/app/clients" && width <= 640) {
          const clientOverflow=await page.locator(".client-table-wrap").evaluate(n=>n.scrollWidth-n.clientWidth);
          assert(clientOverflow <= 1, "mobile client records must fit without sideways scrolling");
        }
        if(["/pricing","/admin?view=accounts","/admin/operations?section=users","/admin/operations?section=pricing","/admin/billing","/app/billing","/app/clients","/app/connections","/app/smart-cards","/app/growth","/app?view=availability","/app?view=event-types"].includes(route))
          await page.screenshot({path:`test-results/qa-${route.replace(/[^a-z0-9]/gi,"-")}-${width}.png`,fullPage:true});
      }
    }
  }

  // Review the redesigned workspace sections without changing billing or live bookings.
  const polishPage=pages[1];
  for(const width of [390,1440]) {
    await polishPage.setViewportSize({width,height:900});
    await polishPage.goto(origin+"/app/billing");
    await polishPage.locator(".subscription-account-card").waitFor();
    for(const label of ["Overview","Plans","Usage & credits","Invoices"]) {
      const tab=polishPage.getByRole("group",{name:"Billing sections"}).getByRole("button",{name:label,exact:true});
      await tab.click();assert.equal(await tab.getAttribute("aria-pressed"),"true");
      assert.ok(await polishPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await polishPage.screenshot({path:`test-results/billing-${label.replaceAll(/[^a-z0-9]/gi,"-")}-${width}.png`,fullPage:true});
    }
    await polishPage.goto(origin+"/app?view=availability");
    await polishPage.getByRole("tab",{name:"Weekly hours",exact:true}).waitFor();
    await polishPage.getByLabel("Apply schedule preset").selectOption("split");
    assert.equal(await polishPage.getByLabel("Monday start time 2",{exact:true}).inputValue(),"13:00");
    await polishPage.screenshot({path:`test-results/availability-split-hours-${width}.png`,fullPage:true});
    await polishPage.getByRole("tab",{name:"Date exceptions",exact:true}).click();
    await polishPage.getByLabel("Exception date",{exact:true}).waitFor();
    await polishPage.screenshot({path:`test-results/availability-date-exceptions-${width}.png`,fullPage:true});
    await polishPage.getByRole("tab",{name:"Booking rules",exact:true}).click();
    await polishPage.getByLabel("Minimum notice",{exact:true}).waitFor();
    await polishPage.screenshot({path:`test-results/availability-booking-rules-${width}.png`,fullPage:true});
    await polishPage.goto(origin+"/app/growth");
    for(const label of ["Offers","Classes","Memberships","Coupons","Orders"]) {
      const tab=polishPage.getByRole("tab",{name:label,exact:true});
      await tab.click();assert.equal(await tab.getAttribute("aria-selected"),"true");
      assert.ok(await polishPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await polishPage.screenshot({path:`test-results/growth-${label.toLowerCase()}-${width}.png`,fullPage:true});
    }
  }
  const localContext=await browser.newContext({timezoneId:"America/Los_Angeles",storageState:await member.storageState()});
  const localPage=await localContext.newPage();
  await localPage.goto(origin+"/app/calendar");
  assert.equal(await localPage.getByLabel("Timezone",{exact:true}).inputValue(),"auto");
  await localPage.getByRole("button",{name:"+ New appointment",exact:true}).click();
  const localDialog=localPage.getByRole("dialog",{name:"Create appointment"});
  assert.equal(await localDialog.getByLabel("Time zone",{exact:true}).inputValue(),"auto");
  // Location UI is mode-dependent: structured address, virtual link, or business status text.
  const addressInput=localDialog.getByLabel(/^(Meeting address|Customer service address)$/);
  const linkInput=localDialog.getByLabel("Meeting link for this appointment",{exact:true});
  if(await addressInput.count()) await addressInput.fill("120 Main Street");
  else if(await linkInput.count()) await linkInput.fill("https://meet.example.com/qa");
  else await localDialog.getByText(/^Location:/).waitFor({state:"visible"});
  await localDialog.getByRole("button",{name:"Close dialog",exact:true}).click();
  await localContext.close();

  const calendarPage = pages[1];
  await calendarPage.route("**/api/calendars/google", (route) => route.fulfill({ json: {
    configured: true, isAdmin: true, redirectUri: "", maximumAccounts: 5,
    jobs: { pending: 0, failed: 0 },
    connections: [{ account_sub: "fixture", account_email: "a-long-google-calendar-address@example.com",
      status: "connected", check_conflicts: true, sync_events: true, last_sync_at: null,
      last_error: "Google Calendar isn’t available to connect right now. Please try again later or contact support." }],
  } }));
  for (const width of [375, 390, 768, 1440]) {
    await calendarPage.setViewportSize({ width, height: 900 });
    await calendarPage.goto(origin + "/app/connections");
    const account = calendarPage.locator(".gc-account");
    await account.getByText("Needs attention", { exact: true }).waitFor();
    await account.getByRole("link", { name: /Enable Google Calendar API/ }).waitFor();
    const layout = await account.evaluate((node) => {
      const main = node.querySelector(".ui-list-main").getBoundingClientRect();
      const actions = node.querySelector(".gc-actions").getBoundingClientRect();
      return { textWidth: main.width, actionsBelow: actions.top >= main.bottom - 1,
        pageOverflow: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    assert.ok(layout.textWidth >= 180, JSON.stringify({ width, layout }));
    assert.ok(layout.actionsBelow);
    assert.equal(layout.pageOverflow, false);
    await calendarPage.screenshot({ path: `test-results/calendar-connection-${width}.png` });
  }
  await calendarPage.unroute("**/api/calendars/google");
  for (const width of [390, 1440]) {
    await calendarPage.setViewportSize({width, height:900});
    await calendarPage.goto(origin+"/app/calendar");
    await calendarPage.getByRole("button", {name:"+ New appointment", exact:true}).click();
    const appointmentDialog=calendarPage.getByRole("dialog", {name:"Create appointment"});
    const spacing=await appointmentDialog.locator(".appointment-form > label").evaluateAll(labels=>labels.map(label=>{
      const style=getComputedStyle(label);
      return {top:style.marginTop,bottom:style.marginBottom};
    }));
    assert.ok(spacing.length>0 && spacing.every(s=>s.top==="0px" && s.bottom==="0px"), "Appointment labels must not double the form grid spacing");
    await appointmentDialog.getByLabel("Enter a custom time outside availability").check();
    await appointmentDialog.getByLabel("Custom time", {exact:true}).waitFor();
    await appointmentDialog.getByLabel("Reason for override", {exact:true}).waitFor();
    assert.ok(await appointmentDialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1), "Appointment dialog must fit the viewport");
    await calendarPage.screenshot({path:`test-results/manual-appointment-spacing-${width}.png`});
    await appointmentDialog.getByRole("button", {name:"Close dialog",exact:true}).click();
  }

  const adminMenu = pages[2];
  await adminMenu.setViewportSize({ width: 1440, height: 900 });
  await adminMenu.goto(origin + "/admin/operations?section=health");
  const workspaceMenu = pages[1];
  await workspaceMenu.setViewportSize({width:1440,height:1000});
  await workspaceMenu.goto(origin+"/app/clients");
  const businessGroup = workspaceMenu.locator("#workspace-navigation [data-group='Business']");
  await businessGroup.waitFor();
  assert.equal(await businessGroup.count(), 1);
  const businessHeading = businessGroup.locator(".shell-nav-heading");
  if (await businessGroup.getAttribute("data-open") !== "true") await businessHeading.click();
  assert.equal(await businessHeading.getAttribute("aria-expanded"), "true");
  await businessGroup.getByRole("link",{name:"Team",exact:true}).waitFor();
  await workspaceMenu.screenshot({path:"test-results/workspace-menu-compact.png"});
  const settingsNav = adminMenu.getByRole("navigation", { name: "Platform", exact: true });
  const healthLink = settingsNav.getByRole("link", { name: "System health" });
  await healthLink.waitFor();
  assert.equal(await healthLink.getAttribute("aria-current"), "page");
  const group = settingsNav.locator("..");
  const appearance = await group.evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundColor, padding: style.padding, border: style.borderTopWidth };
  });
  assert.deepEqual(appearance, { background: "rgba(0, 0, 0, 0)", padding: "0px", border: "0px" });
  await adminMenu.screenshot({ path: "test-results/admin-health-sidebar.png" });
  await adminMenu.goto(origin + "/admin");
  const billingToggle = adminMenu.getByRole("button", { name: "Revenue", exact: true });
  assert.equal(await billingToggle.getAttribute("aria-expanded"), "false");
  await billingToggle.click();
  await adminMenu.getByRole("navigation", { name: "Revenue", exact: true }).getByRole("link", { name: "Subscriptions" }).waitFor();
  await billingToggle.click();
  await adminMenu.getByRole("textbox", { name: "Filter admin sections" }).fill("supplier");
  await adminMenu.getByRole("link", { name: "Suppliers & fulfillment", exact: true }).waitFor();
  await adminMenu.getByRole("textbox", { name: "Filter admin sections" }).press("Escape");
  await adminMenu.screenshot({ path: "test-results/admin-menu-desktop.png" });
  await adminMenu.setViewportSize({ width: 390, height: 844 });
  await adminMenu.getByRole("button", { name: "Toggle admin navigation" }).click();
  const supportToggle = adminMenu.getByRole("button", { name: "Support", exact: true });
  if ((await supportToggle.getAttribute("aria-expanded")) !== "true") {
    await supportToggle.click();
  }
  await adminMenu.getByRole("navigation", { name: "Support", exact: true }).getByRole("link", { name: "Support desk" }).waitFor();
  await adminMenu.locator("#admin-console-links").getByRole("button", { name: "Sign out" }).waitFor();
  assert.ok(await adminMenu.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await adminMenu.screenshot({ path: "test-results/admin-menu-mobile.png" });

  // Master-admin-only storefront visibility is a real UI switch, separate from checkout.
  await adminMenu.setViewportSize({width:1440,height:1000});
  await adminMenu.goto(origin+"/admin/operations?section=marketplace");
  await adminMenu.getByRole("button",{name:"Settings",exact:true}).click();
  const storeSwitch=adminMenu.getByRole("switch",{name:"Marketplace visible to customers"});
  await storeSwitch.waitFor();
  await Promise.all([
    adminMenu.waitForResponse(r=>r.url().endsWith("/api/admin/marketplace") && r.request().method()==="POST" && r.status()===200),
    storeSwitch.uncheck(),
  ]);
  await adminMenu.getByText("Marketplace is hidden.",{exact:true}).waitFor();
  await adminMenu.screenshot({path:"test-results/marketplace-visibility-desktop.png",fullPage:true});
  await pages[1].goto(origin+"/app/clients");
  assert.equal(await pages[1].locator('.shell-nav-group a[href="/marketplace"]').count(),0);
  await Promise.all([
    adminMenu.waitForResponse(r=>r.url().endsWith("/api/admin/marketplace") && r.request().method()==="POST" && r.status()===200),
    storeSwitch.check(),
  ]);
  await adminMenu.getByText("Marketplace is visible. Checkout still requires its own readiness checks.",{exact:true}).waitFor();

  await adminMenu.setViewportSize({width:1440,height:1000});
  await adminMenu.goto(origin+"/admin/suppliers");
  const platformMenu=adminMenu.getByRole("navigation",{name:"Commerce",exact:true});
  assert.equal(await platformMenu.locator('a[href="/admin/gelato"]').count(),0);
  await adminMenu.getByRole("navigation",{name:"Supplier sections"}).getByRole("link",{name:"Integrations",exact:true}).click();
  await adminMenu.getByRole("heading",{name:"Gelato",exact:true}).waitFor();
  assert.equal(await platformMenu.getByRole("link",{name:"Suppliers & fulfillment",exact:true}).getAttribute("aria-current"),"page");
  await adminMenu.screenshot({path:"test-results/commerce-supplier-integrations-desktop.png",fullPage:true});
  await adminMenu.setViewportSize({width:390,height:844});
  assert.ok(await adminMenu.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await adminMenu.screenshot({path:"test-results/commerce-supplier-integrations-mobile.png",fullPage:true});
  await adminMenu.goto(origin+"/admin/gelato");
  await adminMenu.waitForURL((url)=>url.pathname==="/admin/suppliers" && url.searchParams.get("view")==="integrations");
  assert.equal(new URL(adminMenu.url()).pathname,"/admin/suppliers");
  assert.equal(new URL(adminMenu.url()).searchParams.get("view"),"integrations");

  // Customer-product UI acceptance stays in the isolated fixture: no provider checkout.
  await pages[1].goto(origin+"/app/growth");
  const offerForm=pages[1].locator("form").filter({has:pages[1].getByRole("heading",{name:"Create an offer",exact:true})});
  await offerForm.locator('[name="title"]').fill("QA service package");
  await offerForm.locator('[name="description"]').fill("Three service visits. Contact the business for eligible services.");
  await offerForm.locator('[name="priceDollars"]').fill("75.00");
  await offerForm.locator('[name="creditUnits"]').fill("3");
  await offerForm.locator('[name="unit"]').fill("VISITS");
  await offerForm.getByRole("button",{name:"Save draft offer"}).click();
  await pages[1].getByRole("status").filter({hasText:"Offer saved as a draft"}).waitFor();
  const offerCard=pages[1].locator("article").filter({has:pages[1].getByRole("heading",{name:"QA service package",exact:true})});
  await offerCard.getByRole("button",{name:"Publish offer",exact:true}).click();
  await pages[1].getByRole("status").filter({hasText:"Offer published"}).waitFor();
  const business=(await (await member.request.get(origin+"/api/workspace")).json()).profile.slug;
  await pages[0].goto(origin+"/shop/"+encodeURIComponent(business));
  await pages[0].getByRole("heading",{name:"QA service package",exact:true}).waitFor();
  assert.equal(await pages[0].getByRole("button",{name:"Review offer",exact:true}).isDisabled(),true,"unvalidated checkout stays disabled");
  await pages[0].screenshot({path:"test-results/customer-offers-mobile.png",fullPage:true});

  await pages[1].getByRole("tab",{name:"Coupons",exact:true}).click();
  const couponForm=pages[1].locator("form").filter({has:pages[1].getByRole("heading",{name:"Create a package coupon",exact:true})});
  await couponForm.locator('[name="code"]').fill("QA-SAVE10");
  await couponForm.locator('[name="percentOff"]').fill("10");
  await couponForm.locator('[name="maximumUses"]').fill("3");
  await couponForm.locator('[name="expiresAt"]').fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
  await couponForm.getByRole("button",{name:"Create coupon",exact:true}).click();
  await pages[1].getByRole("status").filter({hasText:"Coupon created."}).waitFor();
  const couponCard=pages[1].locator("article").filter({has:pages[1].getByRole("heading",{name:"QA-SAVE10",exact:true})});
  await couponCard.getByRole("button",{name:"Pause coupon QA-SAVE10",exact:true}).click();
  await couponCard.getByRole("button",{name:"Reactivate coupon QA-SAVE10",exact:true}).waitFor();
  await couponCard.getByRole("button",{name:"Reactivate coupon QA-SAVE10",exact:true}).click();
  await couponCard.getByRole("button",{name:"Pause coupon QA-SAVE10",exact:true}).waitFor();

  for (const route of ["/api/workspace","/api/clients","/api/account","/api/billing"]) {
    for (let sample=0;sample<5;sample++) {
      const start=performance.now();
      const response=await member.request.get(origin+route);
      const elapsedMs=performance.now()-start;
      assert.equal(response.status(),200,route);
      apiTimings.push({route,sample,elapsedMs});
    }
  }
  const robots=await guest.request.get(origin+"/robots.txt");assert.equal(robots.status(),200);assert.match(await robots.text(),/Disallow: \/portal/);
  const sitemap=await guest.request.get(origin+"/sitemap.xml");assert.equal(sitemap.status(),200);assert.doesNotMatch(await sitemap.text(),/\/portal|\/admin|\/api/);
  const privateResponse=await guest.request.get(origin+"/api/account");assert.equal(privateResponse.status(),401);assert.match(privateResponse.headers()["x-robots-tag"],/noindex/);
  const memberAdmin=await member.request.get(origin+"/api/admin");assert.equal(memberAdmin.status(),403);
  const teamList = await member.request.get(origin + "/api/teams");
  assert.equal(teamList.status(), 200);
  const fixtureTeam = (await teamList.json()).organizations.find((org) => org.slug === "fixture-team");
  assert.ok(fixtureTeam);
  const inviteEmail = "browser-invited@example.com";
  const invitation = await member.request.post(origin + "/api/teams", {
    headers: { Origin: origin },
    data: { action: "invite", organization: fixtureTeam.id, email: inviteEmail, role: "staff" },
  });
  assert.equal(invitation.status(), 200, await invitation.text());
  const invitePage = await guest.newPage();
  await invitePage.setViewportSize({ width: 390, height: 844 });
  await invitePage.goto(origin + (await invitation.json()).invitationPath);
  await invitePage.getByLabel("Your name").fill("Browser Teammate");
  assert.equal(await invitePage.getByLabel("Invited email").inputValue(), inviteEmail);
  assert.equal(await invitePage.getByLabel("Invited email").getAttribute("readonly"), "");
  await invitePage.getByLabel("Create a password").fill("An-isolated-password-123456789!");
  await invitePage.getByRole("button", { name: "Create account and join" }).click();
  await invitePage.waitForURL("**/app/team");
  const membership = await guest.request.get(origin + "/api/teams?id=" + fixtureTeam.id);
  assert.equal(membership.status(), 200);
  assert.equal((await membership.json()).role, "staff");
  assert.deepEqual(errors,[]);
  for (const route of [...new Set(apiTimings.map(r=>r.route))]) {
    const samples=apiTimings.filter(r=>r.route===route).map(r=>r.elapsedMs).sort((a,b)=>a-b);
    console.log(`QA fixture API timing ${route}: median=${samples[2].toFixed(1)}ms max=${samples.at(-1).toFixed(1)}ms samples=5`);
  }
  console.log(`QA responsive checks passed: ${results.length} page/viewport combinations; SEO and access smoke passed.`);
} finally {
  fs.writeFileSync("test-results/qa-responsive.json",JSON.stringify({results,apiTimings,errors},null,2));
  await browser.close();
}
