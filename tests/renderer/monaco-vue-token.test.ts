import { afterEach, expect, it, vi } from "vitest"
import { registerVueHighlighting } from "@/components/core/canvas/variants/code/vue-highlighting"
import { codeLanguage } from "@/components/core/canvas/variants/code/language"
import { registerMonacoTheme } from "@/components/core/canvas/variants/code/theme"
afterEach(() => vi.unstubAllGlobals())

it("separates Vue attributes, bound expressions, comments, scripts and styles", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  document.queryCommandSupported = vi.fn(() => false)
  const monaco = await import("monaco-editor")
  const registration = registerVueHighlighting(monaco)
  registerMonacoTheme(monaco)
  monaco.editor.setTheme("vessel-github-light")
  try {
    expect(codeLanguage("/repo/index.vue")).toBe("vue")
    const lines = monaco.editor.tokenize('<template>\n<ElForm class="page" :model="searchForm" @submit="getList()" inline>\n<!-- comment -->\n{{ searchForm.name }}\n</ElForm>\n</template>\n<script setup lang="ts">\nconst total: number = 3\n</script>\n<style scoped>\n.page { color: red; }\n</style>\n<Footer />', "vue")
    const types = (index: number) => lines[index].map(token => token.type)
    expect(types(1)).toContain("tag.vue")
    expect(types(1)).toContain("attribute.value.vue")
    expect(types(1)).toContain("variable.expression.vue")
    expect(types(1)).toContain("function.identifier.vue")
    expect(types(1)).toContain("attribute.name.vue")
    expect(types(2)).toContain("comment.vue")
    expect(types(3)).toContain("variable.expression.vue")
    expect(types(12)).toContain("tag.vue")
    const html = await monaco.editor.colorize('<ElForm class="page" :model="searchForm" />', "vue", {})
    expect(new Set(html.match(/mtk\d+/g)).size).toBeGreaterThan(3)
  } finally { registration.dispose() }
}, 15000)
