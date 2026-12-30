import { expect, test } from "bun:test";
import config from "./wrangler.jsonc";

test("wrangler dev rebuilds after a change to any source file", () => {
  const sources = [...new Bun.Glob("*.{css,js,jsx,svg}").scanSync()].filter(
    (file) => !file.endsWith(".test.js") && file !== "app-html.js",
  );
  expect(config.build.watch_dir.toSorted()).toEqual(sources.toSorted());
});
