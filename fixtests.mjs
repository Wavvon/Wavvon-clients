import { readFileSync, writeFileSync } from "node:fs";
let s = readFileSync("NewTranslationDialog.test.tsx", "utf8");
s = s.replace(/await click\(open\(\)\);\n    await settle\(\);/g, "await click(open());\n    await until(() => onOpen.mock.calls.length > 0);").replace("pick, q, settle, type }", "pick, q, type, until }");
writeFileSync("NewTranslationDialog.test.tsx", s);
let r = readFileSync("languageRows.test.tsx", "utf8");
r = r.replace(/await click\(button\("Open the editor"\)\);\n(\s+)await settle\(\);/g, 'await click(button("Open the editor"));\n$1await until(() => q("h1"));').replace("qa, settle, type }", "qa, settle, type, until }");
r = r.replace(/await click\(qa\("button"\)\.find\(\(b\) => b\.textContent === "Edit"\)\);\n(\s+)await settle\(\);/g, 'await click(qa("button").find((b) => b.textContent === "Edit"));\n$1await until(() => q("h1"));');
r = r.replace(/await click\(qa\("button"\)\.filter\(\(b\) => b\.textContent === "Edit"\)\[0\]\);\n(\s+)await settle\(\);/g, 'await click(qa("button").filter((b) => b.textContent === "Edit")[0]);\n$1await until(() => q("h1"));');
writeFileSync("languageRows.test.tsx", r);
