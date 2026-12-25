import { importAesKey, encryptSecret } from "../src/oauth.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { step7Fixture } from "./step7-journey-fixture.mjs";
import { loadPlaywright, sessionToken } from "./step5-journey-fixture.mjs";
test(
  "studio persists a Step 6 sequence and schedules a mixed Step 2 audience",
  { timeout: 330000 },
  async (t) => {
    let chromium;
    try {
      ({ chromium } = await loadPlaywright());
      await fs.access(
        process.env.LEADINTEL_CHROMIUM_PATH || "/usr/bin/chromium",
      );
    } catch (error) {
      if (process.env.LEADINTEL_REQUIRE_BROWSER === "true") throw error;
      t.skip("Chromium unavailable");
      return;
    }
    const dir =
      process.env.LEADINTEL_CAMPAIGN_ARTIFACT_DIR || "/tmp/leadintel-studio";
    await fs.mkdir(dir, { recursive: true });
    const browser = await chromium.launch({
        executablePath:
          process.env.LEADINTEL_CHROMIUM_PATH || "/usr/bin/chromium",
        headless: true,
        args: ["--no-sandbox"],
      }),
      errors = [];
    let f, page;
    try {
      let previews = 0;
      f = await step7Fixture({
        activated: true,
        additionalFetch: async (input) => {
          if (String(input).includes("api.openai.com")) {
            previews++;
            return Response.json({
              output_text: JSON.stringify({
                reply: "Review this wording.",
                draft: {
                  subject: "Hello {{firstName}}",
                  message: "Welcome to our workshop.",
                },
                citations: [],
                warnings: [],
              }),
              usage: { input_tokens: 10, output_tokens: 10 },
            });
          }
        },
      });
      const aes = await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY);
      f.DB.raw
        .prepare(
          "INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-6.1-sol',1)",
        )
        .run(await encryptSecret("controlled-key", aes));

      f.env.AUTOMATIC_GMAIL_DELIVERY_MODE = "enabled";
      f.DB.raw.exec(
        "UPDATE gmail_connections SET scopes=scopes||' https://www.googleapis.com/auth/gmail.readonly';INSERT INTO outreach_automation_policies(workspace_id,enabled,mode) VALUES('storage-w1',1,'automatic')",
      );
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1100 },
      });
      await context.addCookies([
        { name: "leadintel_session", value: sessionToken, url: f.origin },
      ]);
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === f.origin
          ? route.continue()
          : route.abort(),
      );
      page = await context.newPage();
      page.setDefaultTimeout(30000);
      page.on("pageerror", (error) => errors.push(error.message));
      if (process.env.LEADINTEL_STUDIO_BASELINE) {
        await page.route("**/customer/email-campaigns.js*", (r) =>
          r.fulfill({
            path: process.env.LEADINTEL_STUDIO_BASELINE,
            contentType: "text/javascript",
          }),
        );
        await page.goto(f.origin + "/customer/");
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => LeadIntelCustomerNavigation.openModule(2));
        await page.locator("#email-planning-open").click();
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 920 });
          await page
            .locator("#email-campaign-panel .planning-setup-head")
            .evaluate((n) => n.scrollIntoView());
          await page.screenshot({
            path: path.join(dir, "before" + width + ".png"),
          });
        }
        await page.unroute("**/customer/email-campaigns.js*");
      }
      await page.goto(f.origin + "/customer/");
      await page.waitForFunction(
        () =>
          window.LeadIntelServerBridge?.ready &&
          LeadIntelServerBridge.session?.authenticated &&
          window.LeadIntelEmailCampaignUI,
        null,
        { timeout: 25000 },
      );
      await page.waitForLoadState("networkidle");
      const root = page.locator("#campaign-studio"),
        click = (a) =>
          root
            .locator('[data-do="' + a + '"]')
            .first()
            .click(),
        fill = async (k, v) => {
          const node = root.locator('[data-field="' + k + '"]');
          await node.fill(v);
          assert.equal(await node.inputValue(), v);
        };
      const enter = async (n) => {
        await page.evaluate(
          (n) => LeadIntelCustomerNavigation.openModule(n),
          n,
        );
        if (n === 2) await page.locator("#email-planning-open").click();
        await page
          .locator(
            n === 2
              ? "#email-campaign-panel .studio-entry"
              : '#messages-hub [data-mh="studio-templates"]',
          )
          .click();
      };
      const check = async (name) => {
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 920 });
          assert.ok(
            await root.evaluate((d) =>
              [d, ...d.querySelectorAll("main,footer,header")].every(
                (x) => x.scrollWidth <= x.clientWidth + 1,
              ),
            ),
          );
          await page.screenshot({
            path: path.join(dir, name + width + ".png"),
          });
        }
      };
      await page.evaluate(() => window.LeadIntelCampaignModuleLoader(6));
      await enter(6);
      await click("new");
      await fill("name", "Product launch");
      await fill("subject", "Hello {{firstName}}");
      await fill("body", "Welcome.");
      await root.getByText("AI writing assistant").click();
      await fill("prompt", "Invite the reader to a workshop.");
      await click("generate");
      await root.locator("[data-do=apply]").waitFor({ timeout: 12000 });
      assert.equal(
        await root.locator("[data-field=body]").inputValue(),
        "Welcome.",
      );
      await click("apply");
      assert.equal(previews, 1);
      assert.equal(
        await root.locator("[data-field=body]").inputValue(),
        "Welcome to our workshop.",
      );
      await click("more");
      await fill("subject", "Workshop details");
      await fill("body", "Would Tuesday work?");
      await click("save");
      await root.getByText("Saved · v1").waitFor({ timeout: 4000 });
      await check("editor");
      await page.reload();
      await page.waitForLoadState("networkidle");
      await enter(2);
      await click("new");
      await fill("name", "Winter");
      await root
        .locator("#pick")
        .selectOption({ label: "Product launch · v1" });
      await click("load");
      await click("search");
      await root.locator("[data-contact]").first().check();
      await click("add");
      await root.getByText(/External list/).click();
      await root.locator("#studio-paste").click();
      await page.keyboard.insertText(
        "email,name,First Name,Project site,Phone,c1,c2,c3,c4,c5,c6,c7\nlisa@sample.example,Lisa,Lisa,the north link,,,,,,,,\nlisa@sample.example,Lisa,Lisa,the north link,,,,,,,,",
      );
      await click("import");
      await root.getByText(/Recipients · 2/).waitFor();
      await root.getByText("projectsite: the north link").waitFor();
      await root.getByText(/· {{projectsite}}$/).waitFor();
      await fill("daily", "1");
      await check("audience");
      await click("review");
      await root.locator("#attest").check();
      await check("review");
      await click("launch");
      await page.locator("[data-li-accept]").click();
      await root.getByText("Winter · active").waitFor();
      assert.equal(f.providerRequests.length, 0);
      assert.deepEqual(errors, []);
    } catch (e) {
      console.error(
        errors,
        await page
          ?.locator("#campaign-studio")
          .innerText({ timeout: 500 })
          .catch(() => ""),
      );
      throw e;
    } finally {
      await browser.close();
      await f?.close();
    }
  },
);
