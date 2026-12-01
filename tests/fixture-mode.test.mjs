import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

function loadTs(file) {
  const filename = path.resolve(file);
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return mod.exports;
}

const mode = loadTs("src/lib/fixture-mode.ts");

const env = (overrides = {}) => ({
  ZENVIO_ISOLATED_FIXTURES: "true",
  DATABASE_URL: "postgresql://postgres:secret@localhost:5432/zenvio_fixture",
  BETTER_AUTH_URL: "http://localhost:3100",
  NEXT_PUBLIC_APP_URL: "http://localhost:3100",
  ...overrides,
});

test("fixture mode is off unless explicitly opted in", () => {
  assert.equal(mode.fixtureMode({}), false);
  assert.equal(mode.fixtureMode(env({ ZENVIO_ISOLATED_FIXTURES: "false" })), false);
  assert.equal(mode.fixtureMode(env({ ZENVIO_ISOLATED_FIXTURES: "" })), false);
});

test("fixture mode requires both the database and the app to be loopback", () => {
  assert.equal(mode.fixtureMode(env()), true);
  assert.equal(mode.fixtureMode(env({ DATABASE_URL: "postgresql://db.example.com/zenvio" })), false);
  assert.equal(mode.fixtureMode(env({ BETTER_AUTH_URL: "https://gozenvio.com" })), false);
  assert.equal(
    mode.fixtureMode(env({ BETTER_AUTH_URL: undefined, NEXT_PUBLIC_APP_URL: "https://gozenvio.com" })),
    false,
  );
  assert.equal(mode.fixtureMode(env({ DATABASE_URL: "not a url" })), false);
  assert.equal(mode.fixtureMode(env({ BETTER_AUTH_URL: "http://127.0.0.1:3100" })), true);
});

test("a production-shaped deployment can never enable the mail or auth bypass", () => {
  const production = env({
    DATABASE_URL: "postgresql://db.internal.example/zenvio",
    BETTER_AUTH_URL: "https://gozenvio.com",
  });
  assert.equal(mode.fixtureAuthBypass(production), false);
  assert.equal(mode.fixtureMailStub(production), false);
  assert.equal(mode.fixtureAuthBypass(env()), true);
  assert.equal(mode.fixtureMailStub(env()), true);
});

test("sign-up and verification use the same fixture guard", () => {
  const route = fs.readFileSync("src/app/api/auth/route.ts", "utf8");
  const auth = fs.readFileSync("src/lib/auth.ts", "utf8");
  assert.match(route, /!await mailReady\(\) && !fixtureMailStub\(\)/);
  assert.match(auth, /if \(fixtureMailStub\(\)\) return;/);
  assert.match(auth, /!fixtureAuthBypass\(\)/);
  // Production behaviour is unchanged: no provider means sign-up fails closed.
  assert.match(route, /403/);
  assert.doesNotMatch(route, /fixtureMailStub\(\)\s*\|\|\s*true/);
});
