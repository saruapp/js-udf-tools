import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/interfaces/index.ts",
    "src/adapters/rn/index.ts",
    "src/browser.ts",
    "src/docx.ts",
    "src/docx-read.ts",
    "src/pdf.ts",
    "src/ocr.ts",
    "src/signature.ts",
    "src/signature-node.ts",
  ],
  format: ["cjs", "esm"],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  target: "es2020",
  esbuildOptions(options, context) {
    // CJS çıktıda `import()` yerine `require()` üret: Jest/CommonJS tüketicileri
    // VM içinde native dynamic import çağıramaz (isteğe bağlı peer yükleme).
    if (context.format === "cjs") {
      options.supported = { ...options.supported, "dynamic-import": false };
    }
  },
});
