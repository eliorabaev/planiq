import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ts from "typescript"

import { buildCanonicalProjectBrief } from "../lib/project-brief.ts"
import { createProjectState } from "../lib/project-state.ts"

async function loadReviewModule() {
  const root = new URL("../", import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier.startsWith("@/") &&
        context.parentURL?.startsWith(root.href)
      ) {
        const path = specifier.slice(2)
        return nextResolve(
          new URL(
            `${path}.${path.startsWith("components/") ? "tsx" : "ts"}`,
            root
          ).href,
          context
        )
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (!url.startsWith(root.href) || !url.endsWith(".tsx")) {
        return nextLoad(url, context)
      }
      return {
        format: "module",
        shortCircuit: true,
        source: ts.transpileModule(readFileSync(new URL(url), "utf8"), {
          compilerOptions: {
            jsx: ts.JsxEmit.ReactJSX,
            module: ts.ModuleKind.ESNext,
          },
        }).outputText,
      }
    },
  })
  try {
    return await import("../components/project-review.tsx")
  } finally {
    hooks.deregister()
  }
}

test("review renders a safe, semantic GFM preview with legacy questions", async () => {
  const reviewModule = await loadReviewModule()

  const source =
    buildCanonicalProjectBrief({
      state: createProjectState("preview"),
      profile: "software",
      pendingQuestions: ["עברית | API <img src=x>", "עברית | API <img src=x>"],
    }) +
    "\n![תיאור תמונה](https://example.test/image.png)\n\n" +
    '<img src="https://example.test/raw.png">\n\n' +
    "[קישור חסום](javascript:alert%281%29) [קישור תקין](https://example.test/)\n"
  const html = renderToStaticMarkup(
    createElement(reviewModule.ProjectReview, {
      source,
      isOpen: true,
      onBack() {},
    })
  )

  assert.match(
    html,
    /class="typeset-scroll" role="region"[^>]*tabindex="0"><table>/
  )
  assert.match(html, /<th scope="col"><bdi>פירוט<\/bdi><\/th>/)
  assert.equal((html.match(/עברית \| API &lt;img src=x&gt;/g) ?? []).length, 1)
  assert.match(html, /<bdi>תיאור תמונה<\/bdi>/)
  assert.match(
    html,
    /&lt;img src=&quot;https:\/\/example\.test\/raw\.png&quot;&gt;/
  )
  assert.match(html, /<bdi>קישור חסום<\/bdi>/)
  assert.match(
    html,
    /href="https:\/\/example\.test\/" referrerPolicy="no-referrer"/i
  )
  assert.doesNotMatch(html, /<img\b|image\.png|href="javascript:/i)
})

test("review surfaces deterministic fallback notice and keeps edit/export actions available", async () => {
  const reviewModule = await loadReviewModule()
  const source = buildCanonicalProjectBrief({
    state: createProjectState("fallback"),
    profile: "software",
    description: "אפליקציה לקביעת תורים למספרה",
  })
  const html = renderToStaticMarkup(
    createElement(reviewModule.ProjectReview, {
      source,
      sourceKey: source,
      draftKey: source,
      fallbackUsed: true,
      onRegenerate() {},
      isOpen: true,
      onBack() {},
    })
  )

  assert.match(html, /מצב גיבוי דטרמיניסטי/)
  assert.match(html, /ניסוח מחדש/)
  assert.match(html, /עריכת המסמך/)
  assert.match(html, /אישור המסמך/)
  assert.match(html, /העתקת המסמך/)
  assert.match(html, /הורדה כ־Markdown/)
})
