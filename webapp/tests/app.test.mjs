// 빌드한 앱을 외부 키 없이 띄워 화면과 API 를 확인한다. `npm run build` 뒤 `npm test`.
//
// Kakao·Claude 키와 ML 서비스는 비워 두고 폴백과 안내를 본다. Claude 응답 처리와 카카오 로그인은 가짜 서버로 확인한다. 나머지 로그인
// 상태는 임시 SQLite 에 세션 행을 직접 넣어 만들며, 실제 Google·Kakao 서버와의 로그인은 확인하지 않는다.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "..");
const CATEGORIES = ["자연", "문화", "체험", "포토"];
const readSeed = (name) => JSON.parse(readFileSync(join(ROOT, "data", name), "utf8"));
const restaurants = readSeed("restaurants.seed.json");
const attractions = readSeed("attractions.seed.json");

const dir = mkdtempSync(join(tmpdir(), "tamna-test-"));
const databaseUrl = `file:${join(dir, "test.db")}`;
// 빈 값도 넣어 둬야 개발자의 .env 에 있는 키가 섞이지 않는다.
const noKeys = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  DATABASE_URL: databaseUrl,
  ML_SERVICE_URL: "http://127.0.0.1:9",
  KAKAO_REST_API_KEY: "",
  ANTHROPIC_API_KEY: "",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  KAKAO_CLIENT_ID: "",
  KAKAO_CLIENT_SECRET: "",
  NEXTAUTH_SECRET: "",
  ROUTE_ACCESS_CODE: "",
  ROUTE_RATE_LIMIT: "",
};

const servers = [];
const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
let keyless; // 키가 하나도 없는 서버
let withLogin; // 가짜 OAuth 키와 시크릿, 가짜 Claude 서버 주소를 넣은 서버
let withCode; // 가짜 Claude 서버 주소와 접근 코드, 호출 제한 3회를 넣은 서버
let withKakao; // 카카오 로그인과 장소 검색 서버 대신 가짜 서버에 붙는 서버
let impatient; // 가짜 Claude 서버 주소를 넣고 긴 대기를 줄인 서버
const logs = {}; // 서버 주소별로 모은 출력

// Claude API 자리에 세우는 가짜 서버. 받은 요청을 남기고 claudeReply 를 그대로 돌려준다. null 이면 답하지 않는다.
const claudeRequests = [];
let claudeReply;
const fakeClaude = createHttpServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  claudeRequests.push(JSON.parse(raw));
  if (!claudeReply) return;
  res.writeHead(claudeReply.status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(claudeReply.body));
});

// 카카오 로그인과 장소 검색 서버 자리에 세우는 가짜 서버. 실제 카카오 응답으로는 확인하지 않았다.
const kakaoRequests = [];
let kakaoPlaces;
const fakeKakao = createHttpServer(async (req, res) => {
  if (req.url.startsWith("/v2/local/search/keyword.json?")) {
    res.writeHead(kakaoPlaces.status, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(kakaoPlaces.body));
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  kakaoRequests.push({
    path: req.url,
    form: Object.fromEntries(new URLSearchParams(raw)),
    authorization: req.headers.authorization,
  });
  const token = {
    token_type: "bearer",
    access_token: "fake-access",
    expires_in: 21599,
    refresh_token: "fake-refresh",
    refresh_token_expires_in: 5183999,
    scope: "profile_nickname",
  };
  const profile = { id: 1234567890, kakao_account: { profile: { nickname: "카카오 사용자" } } };
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(req.url === "/oauth/token" ? token : profile));
});

function freePort() {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function startApp(env) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
    { cwd: ROOT, env: { ...noKeys, NEXTAUTH_URL: base, ...env }, stdio: ["ignore", "pipe", "pipe"] }
  );
  logs[base] = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => (logs[base] += chunk));
  }
  servers.push(child);
  for (let i = 0; i < 120; i++) {
    assert.equal(child.exitCode, null, "next start 가 바로 끝났다. 먼저 npm run build 를 돌려야 한다.");
    try {
      await fetch(`${base}/api/attractions`);
      return base;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("서버가 60초 안에 뜨지 않았다.");
}

async function waitForLog(base, pattern) {
  for (let i = 0; i < 20 && !pattern.test(logs[base]); i++) await new Promise((r) => setTimeout(r, 100));
  assert.match(logs[base], pattern);
}

async function call(url, { method = "GET", body, cookie, headers } = {}) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null, headers: res.headers };
}

// 호출 제한은 IP 마다 세므로, 서로 영향을 주지 않게 테스트마다 다른 IP 를 쓴다.
const askRoute = (base, body, ip, headers) =>
  call(`${base}/api/route`, {
    method: "POST",
    body,
    headers: { "x-forwarded-for": ip, ...headers },
  });

async function login(name) {
  const user = await prisma.user.create({ data: { name } });
  const sessionToken = `test-${name}`;
  const expires = new Date(Date.now() + 3600_000);
  await prisma.session.create({ data: { sessionToken, userId: user.id, expires } });
  return `next-auth.session-token=${sessionToken}`;
}

before(async () => {
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    cwd: ROOT,
    env: noKeys,
    stdio: "pipe",
  });
  await new Promise((resolve) => fakeClaude.listen(0, "127.0.0.1", resolve));
  keyless = await startApp({});
  const claudeEnv = {
    ANTHROPIC_API_KEY: "fake",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${fakeClaude.address().port}`,
  };
  withLogin = await startApp({
    ...claudeEnv,
    GOOGLE_CLIENT_ID: "fake",
    GOOGLE_CLIENT_SECRET: "fake",
    NEXTAUTH_SECRET: "test-only",
  });
  withCode = await startApp({ ...claudeEnv, ROUTE_ACCESS_CODE: "여행 코드 7", ROUTE_RATE_LIMIT: "3" });
  impatient = await startApp({
    ...claudeEnv,
    NODE_OPTIONS: `--require ${JSON.stringify(join(import.meta.dirname, "short-timeout.cjs"))}`,
  });
  await new Promise((resolve) => fakeKakao.listen(0, "127.0.0.1", resolve));
  withKakao = await startApp({
    KAKAO_CLIENT_ID: "fake-id",
    KAKAO_CLIENT_SECRET: "fake-secret",
    KAKAO_REST_API_KEY: "fake-rest-key",
    NEXTAUTH_SECRET: "test-only",
    FAKE_KAKAO_URL: `http://127.0.0.1:${fakeKakao.address().port}`,
    NODE_OPTIONS: `--require ${JSON.stringify(join(import.meta.dirname, "fake-kakao.cjs"))}`,
  });
});

after(async () => {
  servers.forEach((s) => s.kill());
  fakeClaude.close();
  fakeKakao.close();
  await prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

test("시드는 화면이 쓰는 필드를 갖췄고 이름과 주소에 예시라고 적혀 있다", () => {
  for (const seed of [restaurants, attractions]) {
    assert.ok(seed.length > 0);
    assert.equal(new Set(seed.map((s) => s.id)).size, seed.length);
    for (const s of seed) {
      assert.match(s.name, /^예시 /);
      assert.match(s.address, /지어낸 예시 주소/);
      assert.ok(s.lat > 33.1 && s.lat < 33.6 && s.lng > 126.1 && s.lng < 127, s.id);
    }
  }
  assert.deepEqual(new Set(attractions.map((a) => a.category)), new Set(CATEGORIES));
});

test("키가 없어도 모든 화면이 열리고 문서 제목이 서로 다르다", async () => {
  const paths = ["/", "/food", "/spots", "/community", "/community/new", "/community/some-post", "/mypage"];
  const titles = [];
  for (const path of paths) {
    const res = await fetch(keyless + path);
    assert.equal(res.status, 200, path);
    const [, title] = (await res.text()).match(/<title>([^<]*)<\/title>/);
    assert.match(title, /탐라\(Tamna\)/);
    titles.push(title);
  }
  assert.equal(new Set(titles).size, paths.length, titles.join(" | "));
});

test("없는 주소는 404 와 한국어 안내를 준다", async () => {
  const res = await fetch(keyless + "/nowhere");
  assert.equal(res.status, 404);
  assert.match(await res.text(), /<h1[^>]*>페이지를 찾을 수 없습니다<\/h1>/);
});

test("화면 확대를 막지 않는다", async () => {
  const [viewport] = (await (await fetch(keyless)).text()).match(/<meta name="viewport"[^>]*>/);
  assert.doesNotMatch(viewport, /maximum-scale|user-scalable/);
});

test("맛집은 시드로 답하고 검색어로 거른다", async () => {
  const all = await call(`${keyless}/api/places`);
  assert.deepEqual(all.data, { source: "seed", places: restaurants });
  const noodles = await call(`${keyless}/api/places?query=${encodeURIComponent("국수")}`);
  assert.deepEqual(noodles.data.places, restaurants.filter((r) => r.name.includes("국수")));
  assert.equal(noodles.data.places.length, 1);
});

test("카카오 검색 결과를 쓰고, 실패하면 예시 목록과 안내를 주며 원인을 서버 로그에 남긴다", async () => {
  const search = () => call(`${withKakao}/api/places?query=${encodeURIComponent("국수")}`);
  const found = { id: "1", place_name: "가짜 국수", address_name: "가짜 주소", x: "126.5", y: "33.5" };
  kakaoPlaces = { status: 200, body: { documents: [found] } };
  assert.deepEqual((await search()).data, {
    source: "kakao",
    places: [{ id: "1", name: "가짜 국수", category: "음식점", address: "가짜 주소", lat: 33.5, lng: 126.5 }],
  });

  for (const reply of [{ status: 401, body: {} }, { status: 200, body: {} }]) {
    kakaoPlaces = reply;
    logs[withKakao] = "";
    const { status, data } = await search();
    assert.equal(status, 200);
    assert.equal(data.source, "seed");
    assert.deepEqual(data.places, restaurants.filter((r) => r.name.includes("국수")));
    assert.match(String(data.notice), /카카오 검색에 실패/);
    await waitForLog(withKakao, /카카오 장소 검색 실패/);
    assert.ok(!logs[withKakao].includes("fake-rest-key"));
  }
});

test("명소는 카테고리로 거른다", async () => {
  const all = await call(`${keyless}/api/attractions?category=${encodeURIComponent("전체")}`);
  assert.deepEqual(all.data.attractions, attractions);
  for (const category of CATEGORIES) {
    const { data } = await call(
      `${keyless}/api/attractions?category=${encodeURIComponent(category)}`
    );
    assert.deepEqual(data.attractions, attractions.filter((a) => a.category === category));
  }
});

test("Claude 키가 없으면 가까운 곳끼리 이어 날짜로 나눈 예시 일정을 준다", async () => {
  // 경도로 보면 4번(서), 3번, 1번, 6번(동) 순서다.
  const spotIds = [4, 6, 3, 1].map((n) => `sample-attraction-${n}`);
  const { status, data } = await askRoute(keyless, { spotIds, days: 2 }, "192.0.2.1");
  assert.equal(status, 200);
  assert.equal(data.mock, true);
  assert.match(data.notice, /ANTHROPIC_API_KEY/);
  assert.deepEqual(
    data.days.map((d) => d.stops.map((s) => s.name)),
    [["예시 돌담 마을", "예시 민속 전시관"], ["예시 오름", "예시 해녀 물질 체험장"]]
  );

  // 딱 나누어떨어지지 않아도 고른 날수를 채우고, 장소가 날수보다 적을 때만 줄인다.
  for (const [spots, days, perDay] of [[5, 4, [2, 1, 1, 1]], [5, 3, [2, 2, 1]], [2, 4, [1, 1]]]) {
    const ids = attractions.slice(0, spots).map((a) => a.id);
    const { data } = await askRoute(keyless, { spotIds: ids, days }, "192.0.2.1");
    assert.deepEqual(data.days.map((d) => d.stops.length), perDay);
    assert.deepEqual(data.days.map((d) => d.day), perDay.map((_, i) => i + 1));
    assert.match(data.summary, new RegExp(`${spots}곳을 ${perDay.length}일 동안`));
  }
});

test("예시 일정 문장은 이동수단에 맞는 조사를 쓰고, 하루 장소를 오전·오후·저녁에 고루 나눈다", async () => {
  const ask = (count, transport) =>
    askRoute(keyless, { spotIds: attractions.slice(0, count).map((a) => a.id), days: 1, transport }, "192.0.2.31");
  for (const [transport, phrase] of [["렌터카", "렌터카로"], ["대중교통", "대중교통으로"], ["도보", "도보로"]]) {
    const { data } = await ask(1, transport);
    assert.equal(data.summary, `선택한 1곳을 1일 동안 ${phrase} 둘러보는 예시 일정입니다.`);
  }
  for (const [count, slots] of [
    [1, "오전"],
    [2, "오전 오후"],
    [3, "오전 오후 저녁"],
    [4, "오전 오전 오후 저녁"],
    [8, "오전 오전 오전 오후 오후 오후 저녁 저녁"],
  ]) {
    const { data } = await ask(count, "도보");
    assert.equal(data.days[0].stops.map((s) => s.time).join(" "), slots);
  }
});

const claudeMessage = (text) => ({
  status: 200,
  body: {
    type: "message",
    role: "assistant",
    content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text }],
  },
});
const plan = {
  summary: "요약",
  days: [{ day: 1, title: "첫날", stops: [{ name: "예시 오름", time: "오전", note: "팁" }] }],
};
const claudePlan = claudeMessage("```json\n" + JSON.stringify(plan) + "\n```");

test("Claude 에는 시드에서 찾은 장소만 보내고, 받은 일정에 좌표를 붙인다", async () => {
  claudeRequests.length = 0;
  claudeReply = claudePlan;
  const { data } = await askRoute(
    withLogin,
    {
      spotIds: ["sample-attraction-1"],
      spots: [{ id: "sample-attraction-1", name: "보낸 이름", address: "보낸 주소" }],
      transport: "대중교통",
      prefs: "여유롭게",
    },
    "192.0.2.2"
  );
  assert.equal(data.mock, false);
  assert.equal(data.notice, undefined);
  assert.equal(data.summary, "요약");
  assert.deepEqual(data.days[0].stops, [
    { name: "예시 오름", time: "오전", note: "팁", lat: 33.47, lng: 126.8 },
  ]);
  assert.equal(claudeRequests.length, 1);
  const prompt = claudeRequests[0].messages[0].content;
  assert.match(prompt, /예시 오름/);
  assert.match(prompt, /이동수단 "대중교통", 취향 "여유롭게" 조건을 고려해/);
  assert.doesNotMatch(prompt, /보낸/);
});

test("Claude 요청이 실패하면 다시 부르지 않고, 실패했다는 안내와 예시 일정을 준다", async () => {
  const replies = [
    { status: 500, body: { type: "error", error: { type: "api_error", message: "down" } } },
    { status: 404, body: { type: "error", error: { type: "not_found_error", message: "model" } } },
    claudeMessage("일정을 만들 수 없습니다."),
  ];
  for (claudeReply of replies) {
    claudeRequests.length = 0;
    const { status, data } = await askRoute(
      withLogin,
      { spotIds: ["sample-attraction-1"] },
      "192.0.2.3"
    );
    assert.equal(status, 200);
    assert.equal(data.mock, true);
    assert.match(data.notice, /만들지 못해/);
    assert.doesNotMatch(data.notice + data.summary, /ANTHROPIC_API_KEY/);
    assert.equal(claudeRequests.length, 1);
  }
});

test("Claude 가 답하지 않으면 정한 시간 뒤에 끊고 예시 일정을 준다", { timeout: 20_000 }, async () => {
  claudeRequests.length = 0;
  claudeReply = null;
  const { status, data } = await askRoute(impatient, { spotIds: ["sample-attraction-1"] }, "192.0.2.7");
  assert.equal(status, 200);
  assert.equal(data.mock, true);
  assert.match(data.notice, /만들지 못해/);
  assert.equal(claudeRequests.length, 1);
});

test("Claude 가 준 일정의 모양이 다르면 예시 일정으로 대신한다", async () => {
  const stop = { name: "예시 오름" };
  let asked = 0; // 호출 제한(IP 마다 10회)에 걸리지 않게 IP 를 나눈다.
  for (const reply of [
    null,
    { summary: "요약" },
    { summary: "요약", days: {} },
    { summary: "요약", days: [] },
    { summary: "요약", days: [null] },
    { summary: "요약", days: [{ day: 1, stops: [stop] }, { day: 2 }] },
    { summary: "요약", days: [{ day: 1, stops: [null] }] },
    { summary: "요약", days: [{ day: 1, stops: [{ time: "오전" }] }] },
    { summary: { ko: "요약" }, days: [{ day: 1, stops: [stop] }] },
    { summary: "가".repeat(501), days: [{ day: 1, stops: [stop] }] },
    { summary: "요약", days: Array(8).fill({ day: 1, stops: [stop] }) },
    { summary: "요약", days: [{ day: 1, title: ["첫날"], stops: [stop] }] },
    { summary: "요약", days: [{ day: 1, stops: Array(21).fill(stop) }] },
    { summary: "요약", days: [{ day: 1, stops: [{ name: "가".repeat(101) }] }] },
    { summary: "요약", days: [{ day: 1, stops: [{ ...stop, time: 9 }] }] },
    { summary: "요약", days: [{ day: 1, stops: [{ ...stop, note: { ko: "팁" } }] }] },
  ]) {
    claudeReply = claudeMessage(JSON.stringify(reply));
    const { status, data } = await askRoute(
      withLogin,
      { spotIds: ["sample-attraction-1"] },
      `192.0.2.${20 + (asked++ % 2)}`
    );
    assert.equal(status, 200);
    assert.equal(data.mock, true, JSON.stringify(reply).slice(0, 80));
    assert.match(data.notice, /만들지 못해/);
    assert.deepEqual(data.days.map((d) => d.stops.map((s) => s.name)), [["예시 오름"]]);
  }
});

test("Claude 가 준 일정에서 모르는 필드와 좌표는 버리고, 비워 둔 필드는 받는다", async () => {
  claudeReply = claudeMessage(
    JSON.stringify({
      summary: null,
      notice: { ko: "안내" },
      mock: "아니오",
      days: [
        {
          day: { n: 1 },
          title: null,
          weather: {},
          stops: [
            { name: "예시 오름", lat: 1, lng: 2, note: null, link: "https://example.com" },
            { name: "목록에 없는 곳", lat: 1, lng: 2, time: "저녁" },
          ],
        },
      ],
    })
  );
  const { data } = await askRoute(withLogin, { spotIds: ["sample-attraction-1"] }, "192.0.2.22");
  assert.deepEqual(data, {
    summary: "",
    days: [
      { day: 1, stops: [{ name: "예시 오름", lat: 33.47, lng: 126.8 }, { name: "목록에 없는 곳", time: "저녁" }] },
    ],
    mock: false,
  });
});

test("여행경로 요청의 장소, 이동수단, 취향, 본문 크기를 검사하고 어긋나면 Claude 를 부르지 않는다", async () => {
  claudeRequests.length = 0;
  claudeReply = claudePlan;
  const spotIds = ["sample-attraction-1"];
  const bad = [
    null,
    [],
    {},
    { spotIds: [] },
    { spotIds: [null] },
    { spotIds: ["없는 장소"] },
    { spotIds: Array(11).fill("sample-attraction-1") },
    { spotIds, transport: "순간이동" },
    { spotIds, prefs: 1 },
    { spotIds, prefs: "가".repeat(201) },
  ];
  for (const [i, body] of bad.entries()) {
    const { status, data } = await askRoute(withLogin, body, `198.51.100.${i}`);
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(typeof data.error, "string");
  }
  const huge = await askRoute(withLogin, { spotIds, prefs: "가".repeat(100_000) }, "198.51.100.20");
  assert.equal(huge.status, 413);
  assert.equal(claudeRequests.length, 0);

  const longest = { spotIds, transport: "도보", prefs: "가".repeat(200) };
  assert.equal((await askRoute(withLogin, longest, "198.51.100.21")).data.mock, false);
});

test("여행경로는 접근 코드가 맞아야 하고, IP 마다 정한 횟수까지만 받는다", async () => {
  claudeRequests.length = 0;
  claudeReply = claudePlan;
  const body = { spotIds: ["sample-attraction-1"] };
  const ask = (ip, code) =>
    askRoute(withCode, body, ip, code && { "x-access-code": encodeURIComponent(code) });

  assert.equal((await ask("192.0.2.4")).status, 401);
  assert.equal((await ask("192.0.2.4", "틀린 코드")).status, 401);
  assert.equal(claudeRequests.length, 0);
  assert.equal((await ask("192.0.2.4", "여행 코드 7")).data.mock, false);

  // 틀린 코드도 횟수에 들어가 네 번째부터 막힌다.
  const blocked = await ask("192.0.2.4", "여행 코드 7");
  assert.equal(blocked.status, 429);
  const wait = Number(blocked.headers.get("retry-after"));
  assert.ok(wait > 0 && wait <= 600, String(wait));
  assert.equal(claudeRequests.length, 1);

  // 프록시가 덧붙인 마지막 주소로 센다. 앞의 값은 부르는 쪽이 꾸밀 수 있다.
  assert.equal((await ask("203.0.113.9, 192.0.2.4", "여행 코드 7")).status, 429);
  assert.equal((await ask("192.0.2.5", "여행 코드 7")).status, 200);
});

test("기억할 IP 가 꽉 차면 모두가 아니라 가장 오래된 것부터 지운다", async () => {
  // 서버에 1만 번을 보내면 20초쯤 걸려서 이 모듈만 직접 불러온다.
  const source = readFileSync(join(ROOT, "lib", "guard.ts"), "utf8");
  const compilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
  const { outputText } = ts.transpileModule(source, { compilerOptions });
  const { takeRateLimit } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);
  const ask = (ip) => takeRateLimit(new Request("http://localhost/", { headers: { "x-forwarded-for": ip } }));
  process.env.ROUTE_RATE_LIMIT = "1";

  for (let i = 0; i < 9_999; i++) ask(`old-${i}`);
  assert.equal(ask("recent"), null);
  for (let i = 0; i < 100; i++) ask(`new-${i}`);
  assert.ok(ask("recent") > 0);
  assert.ok(ask("old-100") > 0);
  assert.equal(ask("old-0"), null);
});

test("호출 제한을 정하지 않으면 IP 마다 10회다", async () => {
  const body = { spotIds: ["sample-attraction-1"] };
  for (let i = 0; i < 10; i++) {
    assert.equal((await askRoute(keyless, body, "192.0.2.6")).status, 200);
  }
  assert.equal((await askRoute(keyless, body, "192.0.2.6")).status, 429);
});

test("ML 서비스가 없으면 번역과 감정은 503 안내를 준다", async () => {
  for (const path of ["/api/translate", "/api/emotion"]) {
    const { status, data } = await call(keyless + path, {
      method: "POST",
      body: { text: "혼저옵서예" },
    });
    assert.equal(status, 503, path);
    assert.equal(data.unavailable, true);
  }
});

test("번역과 감정은 문장이 글자가 아니거나 너무 길면 400 이다", async () => {
  for (const path of ["/api/translate", "/api/emotion"]) {
    for (const body of [null, {}, { text: 1 }, { text: " " }, { text: "가".repeat(1001) }]) {
      const { status, data } = await call(keyless + path, { method: "POST", body });
      assert.equal(status, 400, `${path} ${JSON.stringify(body)?.slice(0, 40)}`);
      assert.equal(typeof data.error, "string");
    }
  }
});

test("로그인하지 않으면 쓰기와 내 기록이 401 이다", async () => {
  for (const base of [keyless, withLogin]) {
    for (const path of ["/api/posts", "/api/posts/x/comments", "/api/posts/x/like", "/api/bookmarks"]) {
      const { status } = await call(base + path, { method: "POST", body: {} });
      assert.equal(status, 401, path);
    }
    for (const path of ["/api/me/posts", "/api/me/comments", "/api/me/bookmarks"]) {
      assert.equal((await call(base + path)).status, 401, path);
    }
  }
});

test("설정한 OAuth provider 만 로그인 목록에 나온다", async () => {
  const { data } = await call(`${withLogin}/api/auth/providers`);
  assert.deepEqual(Object.keys(data), ["google"]);
});

test("카카오로 로그인하면 사용자와 세션이 저장되고, 로그아웃하면 세션이 지워진다", async () => {
  const jar = new Map();
  const visit = async (path, form) => {
    const res = await fetch(withKakao + path, {
      method: form ? "POST" : "GET",
      body: form && new URLSearchParams(form),
      headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      redirect: "manual",
    });
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    return res;
  };
  const csrfToken = async () => (await (await visit("/api/auth/csrf")).json()).csrfToken;
  const callback = (state) => visit(`/api/auth/callback/kakao?code=fake-code&state=${state}`);

  // state 가 다르면 토큰을 요청하지 않고 로그인도 되지 않는다.
  await visit("/api/auth/signin/kakao", { csrfToken: await csrfToken() });
  await callback("wrong");
  assert.equal(kakaoRequests.length, 0);
  assert.equal(jar.has("next-auth.session-token"), false);

  const signIn = await visit("/api/auth/signin/kakao", {
    csrfToken: await csrfToken(),
    callbackUrl: `${withKakao}/mypage`,
  });
  const authorize = new URL(signIn.headers.get("location"));
  assert.equal(authorize.origin + authorize.pathname, "https://kauth.kakao.com/oauth/authorize");
  assert.equal(authorize.searchParams.get("client_id"), "fake-id");
  const redirectUri = `${withKakao}/api/auth/callback/kakao`;
  assert.equal(authorize.searchParams.get("redirect_uri"), redirectUri);

  const done = await callback(authorize.searchParams.get("state"));
  assert.equal(done.headers.get("location"), `${withKakao}/mypage`);
  assert.deepEqual(kakaoRequests.map((r) => r.path), ["/oauth/token", "/v2/user/me"]);
  const { code, client_id, client_secret, redirect_uri } = kakaoRequests[0].form;
  assert.deepEqual(
    { code, client_id, client_secret, redirect_uri },
    { code: "fake-code", client_id: "fake-id", client_secret: "fake-secret", redirect_uri: redirectUri }
  );
  assert.match(kakaoRequests[1].authorization, /^bearer fake-access$/i);

  const account = await prisma.account.findFirst({ include: { user: true } });
  assert.equal(account.provider, "kakao");
  assert.equal(account.providerAccountId, "1234567890");
  assert.equal(account.user.name, "카카오 사용자");
  const { user } = await (await visit("/api/auth/session")).json();
  assert.equal(user.id, account.userId);
  assert.equal((await visit("/api/me/posts")).status, 200);

  await visit("/api/auth/signout", { csrfToken: await csrfToken() });
  assert.equal(await prisma.session.count({ where: { userId: account.userId } }), 0);
  assert.equal((await visit("/api/me/posts")).status, 401);
});

test("글, 댓글, 좋아요, 북마크가 저장되고 마이페이지에는 본인 것만 나온다", async () => {
  const writer = await login("writer");
  const reader = await login("reader");
  const post = (path, cookie, body) => call(withLogin + path, { method: "POST", cookie, body });
  const get = async (path, cookie) => (await call(withLogin + path, { cookie })).data;

  const created = await post("/api/posts", writer, { title: "제목", body: "내용", category: "꿀팁" });
  assert.equal(created.status, 201);
  const { id } = created.data.post;

  const comment = await post(`/api/posts/${id}/comments`, reader, { body: "댓글" });
  assert.equal(comment.status, 201);
  assert.deepEqual((await post(`/api/posts/${id}/like`, reader)).data, { liked: true, likeCount: 1 });
  const bookmark = { targetType: "post", targetId: id };
  assert.deepEqual((await post("/api/bookmarks", reader, bookmark)).data, { bookmarked: true });

  const asReader = await get(`/api/posts/${id}`, reader);
  assert.equal(asReader.liked, true);
  assert.equal(asReader.bookmarked, true);
  assert.equal(asReader.post.likeCount, 1);
  assert.deepEqual(asReader.post.comments.map((c) => c.body), ["댓글"]);
  for (const cookie of [writer, undefined]) {
    const { liked, bookmarked } = await get(`/api/posts/${id}`, cookie);
    assert.deepEqual({ liked, bookmarked }, { liked: false, bookmarked: false });
  }

  assert.deepEqual((await get("/api/me/posts", writer)).posts.map((p) => p.id), [id]);
  assert.deepEqual((await get("/api/me/posts", reader)).posts, []);
  assert.deepEqual((await get("/api/me/comments", reader)).comments.map((c) => c.post.id), [id]);
  assert.deepEqual((await get("/api/me/comments", writer)).comments, []);
  assert.deepEqual((await get("/api/me/bookmarks", reader)).posts.map((p) => p.id), [id]);
  assert.deepEqual((await get("/api/me/bookmarks", writer)).posts, []);

  // 다시 누르면 풀린다.
  assert.deepEqual((await post(`/api/posts/${id}/like`, reader)).data, { liked: false, likeCount: 0 });
  assert.deepEqual((await post("/api/bookmarks", reader, bookmark)).data, { bookmarked: false });
  assert.deepEqual((await get("/api/me/bookmarks", reader)).posts, []);
});

test("좋아요와 북마크를 한꺼번에 여러 번 보내도 오류 없이 현재 상태를 돌려준다", async () => {
  const cookie = await login("clicker");
  const send = (path, body) => call(withLogin + path, { method: "POST", cookie, body });
  const created = await send("/api/posts", { title: "동시 요청", body: "내용" });
  const { id } = created.data.post;
  const atOnce = (path, body) => Promise.all(Array.from({ length: 6 }, () => send(path, body)));

  for (let round = 0; round < 10; round++) {
    const likes = await atOnce(`/api/posts/${id}/like`);
    assert.deepEqual(likes.map((r) => r.status), Array(6).fill(200));
    const post = await prisma.post.findUnique({ where: { id }, include: { likes: true } });
    assert.equal(post.likeCount, post.likes.length);
    for (const { data } of likes) assert.equal(data.likeCount, data.liked ? 1 : 0);

    const bookmarks = await atOnce("/api/bookmarks", { targetType: "post", targetId: id });
    assert.deepEqual(bookmarks.map((r) => r.status), Array(6).fill(200));
  }
});

test("DB 를 읽지 못하면 빈 목록이 아니라 503 을 주고 원인을 서버 로그에 남긴다", async () => {
  const cookie = await login("unlucky");
  const send = (path, body) => call(withLogin + path, { method: "POST", cookie, body });
  const { id } = (await send("/api/posts", { title: "제목", body: "내용" })).data.post;
  await send(`/api/posts/${id}/comments`, { body: "댓글" });
  await send("/api/bookmarks", { targetType: "post", targetId: id });

  const paths = ["/api/posts", `/api/posts/${id}`, "/api/me/posts", "/api/me/comments", "/api/me/bookmarks"];
  await prisma.$executeRawUnsafe('ALTER TABLE "Post" RENAME TO "PostAway"');
  try {
    for (const path of paths) {
      logs[withLogin] = "";
      const { status, data } = await call(withLogin + path, { cookie });
      assert.equal(status, 503, path);
      assert.match(data.error, /불러오지 못했습니다/);
      await waitForLog(withLogin, /PostAway|main\.Post/);
    }
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "PostAway" RENAME TO "Post"');
  }
  for (const path of paths) assert.equal((await call(withLogin + path, { cookie })).status, 200, path);
});

test("DB 에 저장하지 못하면 503 과 안내를 주고 저장된 것은 그대로 둔다", async () => {
  const cookie = await login("unsaved");
  const send = (path, body) => call(withLogin + path, { method: "POST", cookie, body });
  const { id } = (await send("/api/posts", { title: "제목", body: "내용" })).data.post;
  const writes = [
    ["Post", "/api/posts", { title: "제목", body: "내용" }],
    ["Post", `/api/posts/${id}/comments`, { body: "댓글" }],
    ["Comment", `/api/posts/${id}/comments`, { body: "댓글" }],
    ["Like", `/api/posts/${id}/like`, {}],
    ["Bookmark", "/api/bookmarks", { targetType: "post", targetId: id }],
  ];
  for (const [table, path, body] of writes) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "${table}" RENAME TO "${table}Away"`);
    try {
      const { status, data } = await send(path, body);
      assert.equal(status, 503, `${table} ${path}`);
      assert.match(data.error, /저장하지 못했습니다/);
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "${table}Away" RENAME TO "${table}"`);
    }
  }
  const post = await prisma.post.findUnique({ where: { id }, include: { comments: true, likes: true } });
  assert.deepEqual([post.likeCount, post.likes, post.comments], [0, [], []]);
});

test("세션을 읽지 못하면 로그인하지 않은 것으로 보지 않고 503 을 준다", async () => {
  const cookie = await login("forgotten");
  const { id } = (await call(`${withLogin}/api/posts`, { method: "POST", cookie, body: { title: "제목", body: "내용" } }))
    .data.post;
  const reads = ["/api/me/posts", "/api/me/comments", "/api/me/bookmarks", `/api/posts/${id}`];
  const writes = ["/api/posts", `/api/posts/${id}/comments`, `/api/posts/${id}/like`, "/api/bookmarks"];
  await prisma.$executeRawUnsafe('ALTER TABLE "Session" RENAME TO "SessionAway"');
  try {
    for (const path of [...reads, ...writes]) {
      const method = writes.includes(path) ? "POST" : "GET";
      const { status, data } = await call(withLogin + path, { method, cookie, body: method === "POST" ? {} : undefined });
      assert.equal(status, 503, path);
      assert.match(data.error, /잠시 뒤 다시 시도/);
    }
    // 세션 쿠키가 없는 사람에게는 세션을 읽을 필요가 없다.
    assert.equal((await call(`${withLogin}/api/me/posts`)).status, 401);
    assert.equal((await call(`${withLogin}/api/posts/${id}`)).status, 200);
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "SessionAway" RENAME TO "Session"');
  }
  assert.equal((await call(`${withLogin}/api/me/posts`, { cookie })).status, 200);
  const expired = "next-auth.session-token=없는-세션";
  assert.equal((await call(`${withLogin}/api/me/posts`, { cookie: encodeURI(expired) })).status, 401);
});

test("북마크는 있는 커뮤니티 글만 받는다", async () => {
  const cookie = await login("bookmarker");
  const send = (body) => call(`${withLogin}/api/bookmarks`, { method: "POST", cookie, body });
  assert.equal((await send({ targetType: "restaurant", targetId: "sample-restaurant-1" })).status, 400);
  assert.equal((await send({ targetType: "post", targetId: "없는 글" })).status, 404);
});

test("글과 댓글은 타입, 길이, 분류를 검사하고 없는 글에는 404 를 준다", async () => {
  const cookie = await login("validator");
  const post = (path, body) => call(withLogin + path, { method: "POST", cookie, body });

  const ok = { title: "제목", body: "내용", category: "후기" };
  const badPosts = [
    null,
    { ...ok, title: 1 },
    { ...ok, body: ["내용"] },
    { ...ok, title: "가".repeat(101) },
    { ...ok, body: "가".repeat(5001) },
    { ...ok, category: "없는 분류" },
    { ...ok, category: 1 },
  ];
  for (const body of badPosts) {
    assert.equal((await post("/api/posts", body)).status, 400, JSON.stringify(body)?.slice(0, 60));
  }
  assert.equal((await post("/api/posts", { ...ok, body: "가".repeat(200_000) })).status, 413);
  assert.equal(await prisma.post.count({ where: { author: { name: "validator" } } }), 0);

  const longest = { ...ok, title: "가".repeat(100), body: "가".repeat(5000) };
  const created = await post("/api/posts", longest);
  assert.equal(created.status, 201);
  const comments = `/api/posts/${created.data.post.id}/comments`;
  for (const body of [null, { body: 1 }, { body: "가".repeat(1001) }]) {
    assert.equal((await post(comments, body)).status, 400, JSON.stringify(body)?.slice(0, 60));
  }

  assert.equal((await post("/api/posts/none/comments", { body: "댓글" })).status, 404);
  assert.equal((await post("/api/posts/none/like")).status, 404);
  assert.equal((await post("/api/bookmarks", null)).status, 400);
});
