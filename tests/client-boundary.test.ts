import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

// A server component can render a client component, but it can't CALL a
// function that lives in a "use client" file: Next.js fails at render time with
// "Attempted to call x() from the server but x is on the client". The type
// checker doesn't see the boundary and nothing else catches it until the page
// is opened, so this walks the imports. Components (capitalised) are fine: they
// are rendered, not called.

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "generated" ? [] : walk(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}
const files = ["app", "components", "lib"].flatMap((dir) => walk(dir));
const source = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
const isClient = (file: string) => /^\s*(\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(source.get(file) ?? "");
const clientFiles = files.filter(isClient);

describe("the client boundary", () => {
  it("finds the client files", () => {
    assert.ok(clientFiles.length > 20, `${clientFiles.length} client files`);
    assert.ok(clientFiles.includes(path.join("components", "app", "event-context.tsx")));
  });

  it("has no server file calling a plain function from a client file", () => {
    const problems: string[] = [];
    for (const file of clientFiles) {
      const plain = [...(source.get(file) ?? "").matchAll(/export (?:async )?(?:function|const) ([a-z]\w*)/g)].map((m) => m[1]);
      const importPath = "@/" + file.replace(/\.(ts|tsx)$/, "").split(path.sep).join("/");
      for (const [other, text] of source) {
        if (other === file || isClient(other)) continue;
        for (const name of plain) {
          if (new RegExp(`import[^;]*\\b${name}\\b[^;]*from "${importPath}"`).test(text)) {
            problems.push(`${other} imports ${name}() from the client file ${file}`);
          }
        }
      }
    }
    assert.deepEqual(problems, []);
  });

  it("keeps the event helper a server can call out of the client file that holds the context", () => {
    const context = source.get(path.join("components", "app", "event-context.tsx"))!;
    assert.doesNotMatch(context, /export function toClientEvent/);
    const helper = source.get(path.join("lib", "client-event.ts"))!;
    const code = helper.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""); // what the comments say isn't what the module does
    assert.doesNotMatch(code, /["']use client["']|server-only|prisma/);
  });
});

// A "use server" file may only export async functions (and types, which vanish).
// Exporting anything else, such as a message constant, breaks the whole module
// in Next.js ("Only async functions are allowed to be exported"), which only the
// running app shows.
describe("server action files", () => {
  const isServer = (file: string) => /^\s*(\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(source.get(file) ?? "");
  const serverFiles = files.filter(isServer);

  it("finds them", () => {
    assert.ok(serverFiles.includes(path.join("lib", "actions", "sign-up.ts")));
  });

  it("export nothing but async functions and types", () => {
    for (const file of serverFiles) {
      for (const [line] of (source.get(file) ?? "").matchAll(/^export .*$/gm)) {
        assert.match(line, /^export (async function |type |interface )/, `${file}: ${line}`);
      }
    }
  });
});
