/* 빠른 정적 검사 — 브라우저 없이 몇 초 안에 끝난다. CI와 모든 에이전트가 먼저 돌린다.
   1) HTML 안의 인라인 <script>와 sw.js 문법 검사
   2) index.html·sw.js가 가리키는 로컬 파일이 실제로 있는지
   3) 비밀 키(서비스 롤 키 등)가 커밋되지 않았는지
   4) 앱에 쓰는 정적 파일이 바뀌었는데 sw.js 캐시 이름을 안 올렸는지 (경고만) */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const errors = [];
const warns = [];

// 1) 문법
const htmlFiles = fs.readdirSync(root).filter((f) => f.endsWith(".html"));
for (const f of htmlFiles) {
  const src = read(f);
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(src))) {
    const attrs = m[1] || "";
    if (/\bsrc=/.test(attrs) || /type=["'](?!text\/javascript)/.test(attrs)) continue;
    n++;
    const line = src.slice(0, m.index).split("\n").length;
    try { new vm.Script(m[2], { filename: `${f}:<script #${n}> (line ${line})` }); }
    catch (e) { errors.push(`${f} ${line}번째 줄 근처 스크립트 문법 오류: ${e.message}`); }
  }
}
try { new vm.Script(read("sw.js"), { filename: "sw.js" }); }
catch (e) { errors.push(`sw.js 문법 오류: ${e.message}`); }

// 2) 로컬 파일 참조
const sw = read("sw.js");
const filesBlock = (sw.match(/var FILES = \[([\s\S]*?)\];/) || [])[1] || "";
const swFiles = [...filesBlock.matchAll(/"\.\/([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
const indexRefs = [...read("index.html").matchAll(/["'](?:\.\/)?((?:stickers\/)?[\w-]+\.(?:png|json|js))["']/g)].map((m) => m[1]);
for (const f of new Set([...swFiles, ...indexRefs])) {
  if (!fs.existsSync(path.join(root, f))) errors.push(`없는 파일을 가리킴: ${f}`);
}

// 3) 비밀 키
const secretPatterns = [/sb_secret_[A-Za-z0-9_-]{8,}/, /"role"\s*:\s*"service_role"/, /service_role[^\n]{0,40}eyJ[A-Za-z0-9_-]{20,}/];
const tracked = (() => {
  try { return execSync("git ls-files", { cwd: root }).toString().split("\n").filter(Boolean); }
  catch { return htmlFiles.concat(["sw.js"]); }
})().filter((f) => /\.(html|js|json|md|sql|ya?ml)$/.test(f) && !f.startsWith("node_modules/") && f !== "scripts/check.js");
for (const f of tracked) {
  const t = read(f);
  for (const p of secretPatterns) if (p.test(t)) errors.push(`비밀 키로 보이는 값이 있음: ${f} (${p})`);
}

// 4) 서비스 워커 캐시 이름 (main과 비교, 경고만)
try {
  const base = process.env.BASE_REF || "origin/main";
  const changed = execSync(`git diff --name-only ${base}...HEAD`, { cwd: root, stdio: ["ignore", "pipe", "ignore"] })
    .toString().split("\n").filter(Boolean);
  const cachedChanged = changed.filter((f) => swFiles.includes(f) && f !== "index.html");
  const swCacheChanged = changed.includes("sw.js") &&
    execSync(`git diff ${base}...HEAD -- sw.js`, { cwd: root }).toString().includes("var CACHE");
  if (cachedChanged.length && !swCacheChanged)
    warns.push(`캐시되는 파일이 바뀜(${cachedChanged.join(", ")}). sw.js의 CACHE 이름(예: hanjum-v2)을 올려야 사용자 폰에 새 파일이 갑니다.`);
} catch { /* main 기록이 없으면 건너뜀 */ }

for (const w of warns) console.log("경고: " + w);
if (errors.length) {
  for (const e of errors) console.error("실패: " + e);
  process.exit(1);
}
console.log(`통과: HTML ${htmlFiles.length}개, sw.js, 파일 참조 ${swFiles.length + indexRefs.length}개, 비밀 키 검사 ${tracked.length}개 파일`);
