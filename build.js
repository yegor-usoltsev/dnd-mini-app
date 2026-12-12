import { mkdir, rm, writeFile } from "node:fs/promises";

const PROD = { "process.env.NODE_ENV": JSON.stringify("production") };

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

const avatar = await Bun.file("wallet.svg").bytes();
const ui = await build("app.jsx", {
  define: {
    ...PROD,
    WALLET_AVATAR: JSON.stringify(
      `data:image/svg+xml;base64,${Buffer.from(avatar).toString("base64")}`,
    ),
  },
});
const js = escapeInline(await textOf(ui, ".js"), "script");
const css = escapeInline(await textOf(ui, ".css"), "style");

await writeFile(
  "app-html.js",
  `export const appHtml = ${JSON.stringify(htmlShell(js, css))};\n`,
);

await build("worker.js", { outdir: "dist", naming: "worker.js" });

async function build(entry, extra = {}) {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    define: PROD,
    minify: true,
    ...extra,
  });
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }
  return result;
}

async function textOf(result, suffix) {
  const out = result.outputs.find((o) => o.path.endsWith(suffix));
  return out ? out.text() : "";
}

function escapeInline(value, tag) {
  return value
    .replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`)
    .replace(/<!--/g, "\\x3C!--");
}

function htmlShell(js, css) {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
  <meta name="theme-color" content="#f6f3ef" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#100f0f" media="(prefers-color-scheme: dark)">
  <title>Кошелёк партии</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>${css}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${js}</script>
</body>
</html>`;
}
