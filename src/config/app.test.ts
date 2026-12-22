import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { APP_NAME } from "./app";

/**
 * The display name belongs in `src/config/app.ts` only. This looks at string
 * literals and JSX text in `src/` (not comments or identifiers), plus the CSS
 * and the hand-written files in `public/`.
 */
const ROOT = join(import.meta.dir, "../..");
const CONFIG = "src/config/app.ts";

/** Technical identifiers that contain "kea" and must stay as they are. */
const ALLOWED: RegExp[] = [
  /^kea$/g, // base path fallback, repo name, backup file `app` marker
  /(?<![\w-])kea\.(?=[a-z_]|$)/g, // localStorage prefix and keys
  /(?<![\w-])kea-passcode(?![\w-])/g, // DOM id
  /X-Kea-Passcode/g, // Worker request header
  /--font-kea-display/g, // CSS variable
];

const escaped = APP_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NAME = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu");

function hasName(text: string): boolean {
  return NAME.test(ALLOWED.reduce((rest, pattern) => rest.replace(pattern, ""), text));
}

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (path === "public/decks") return []; // deck content, not app chrome
    if (entry.isDirectory()) return files(path);
    return /\.(tsx?|css|json|html|js|svg|webmanifest|txt)$/.test(path) && !/\.test\.tsx?$/.test(path)
      ? [path]
      : [];
  });
}

function texts(path: string): string[] {
  const source = readFileSync(join(ROOT, path), "utf8");
  if (!/\.tsx?$/.test(path)) return [source.replace(/\/\*[\s\S]*?\*\//g, "")];
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return found;
}

describe("app name", () => {
  test("the check tells display text from technical identifiers", () => {
    expect(hasName(`Install ${APP_NAME}`)).toBe(true);
    expect(hasName(`About — ${APP_NAME}.`)).toBe(true);
    expect(hasName("kea.session.")).toBe(false);
    expect(hasName("X-Kea-Passcode")).toBe(false);
  });

  test("is not hardcoded outside the config", () => {
    const offenders = [...files("src"), ...files("public")]
      .filter((path) => path !== CONFIG)
      .flatMap((path) =>
        texts(path)
          .filter(hasName)
          .map((text) => `${relative(ROOT, join(ROOT, path))}: ${text.trim().slice(0, 80)}`),
      );
    expect(offenders).toEqual([]);
  });
});
