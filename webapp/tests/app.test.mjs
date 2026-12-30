// 빌드한 앱을 외부 키 없이 띄워 화면과 API 를 확인한다. `npm run build` 뒤 `npm test`.
//
// Kakao·Claude 키와 ML 서비스는 비워 두고 폴백과 안내를 본다. Claude 응답 처리는 가짜 서버로 확인한다. 로그인은 OAuth 대신 임시
// SQLite 에 세션 행을 직접 넣어 확인하므로 실제 Google·Kakao 로그인은 확인하지 않는다.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";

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
};

const servers = [];
const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
let keyless; // 키가 하나도 없는 서버
let withLogin; // 가짜 OAuth 키와 시크릿, 가짜 Claude 서버 주소를 넣은 서버

// Claude API 자리에 세우는 가짜 서버. 받은 요청을 남기고 claudeReply 를 그대로 돌려준다.
const claudeRequests = [];
let claudeReply;
const fakeClaude = createHttpServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  claudeRequests.push(JSON.parse(raw));
  res.writeHead(claudeReply.status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(claudeReply.body));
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
    { cwd: ROOT, env: { ...noKeys, NEXTAUTH_URL: base, ...env }, stdio: "ignore" }
  );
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

async function call(url, { method = "GET", body, cookie } = {}) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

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
  withLogin = await startApp({
    GOOGLE_CLIENT_ID: "fake",
    GOOGLE_CLIENT_SECRET: "fake",
    NEXTAUTH_SECRET: "test-only",
    ANTHROPIC_API_KEY: "fake",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${fakeClaude.address().port}`,
  });
});

after(async () => {
  servers.forEach((s) => s.kill());
  fakeClaude.close();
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

test("키가 없어도 모든 화면이 열린다", async () => {
  for (const path of ["/", "/food", "/spots", "/community", "/community/new", "/mypage"]) {
    const res = await fetch(keyless + path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /탐라\(Tamna\)/);
  }
});

test("맛집은 시드로 답하고 검색어로 거른다", async () => {
  const all = await call(`${keyless}/api/places`);
  assert.deepEqual(all.data, { source: "seed", places: restaurants });
  const noodles = await call(`${keyless}/api/places?query=${encodeURIComponent("국수")}`);
  assert.deepEqual(noodles.data.places, restaurants.filter((r) => r.name.includes("국수")));
  assert.equal(noodles.data.places.length, 1);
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
  const spot = (name, lng) => ({ name, category: "자연", address: "", lat: 33.4, lng });
  const { status, data } = await call(`${keyless}/api/route`, {
    method: "POST",
    body: { spots: [spot("서", 126.3), spot("동", 126.9), spot("중", 126.5), spot("중동", 126.7)], days: 2 },
  });
  assert.equal(status, 200);
  assert.equal(data.mock, true);
  assert.deepEqual(
    data.days.map((d) => d.stops.map((s) => s.name)),
    [["서", "중"], ["중동", "동"]]
  );
  const empty = await call(`${keyless}/api/route`, { method: "POST", body: { spots: [] } });
  assert.equal(empty.status, 400);
});

test("Claude 가 준 일정에 좌표를 붙이고, 요청이 실패하면 예시 일정으로 답한다", async () => {
  const spots = [{ name: "예시 오름", category: "자연", address: "", lat: 33.47, lng: 126.8 }];
  const ask = () => call(`${withLogin}/api/route`, { method: "POST", body: { spots, days: 1 } });
  const plan = {
    summary: "요약",
    days: [{ day: 1, title: "첫날", stops: [{ name: "예시 오름", time: "오전", note: "팁" }] }],
  };
  claudeReply = {
    status: 200,
    body: {
      type: "message",
      role: "assistant",
      content: [
        { type: "thinking", thinking: "", signature: "x" },
        { type: "text", text: "```json\n" + JSON.stringify(plan) + "\n```" },
      ],
    },
  };
  const { data } = await ask();
  assert.equal(data.mock, false);
  assert.equal(data.summary, "요약");
  assert.deepEqual(data.days[0].stops, [
    { name: "예시 오름", time: "오전", note: "팁", lat: 33.47, lng: 126.8 },
  ]);
  assert.match(claudeRequests[0].messages[0].content, /예시 오름/);

  claudeReply = { status: 404, body: { type: "error", error: { type: "not_found_error", message: "model" } } };
  assert.equal((await ask()).data.mock, true);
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
  assert.equal(asReader.bookmarked, true);
  assert.equal(asReader.post.likeCount, 1);
  assert.deepEqual(asReader.post.comments.map((c) => c.body), ["댓글"]);
  assert.equal((await get(`/api/posts/${id}`, writer)).bookmarked, false);
  assert.equal((await get(`/api/posts/${id}`)).bookmarked, false);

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

test("북마크는 있는 커뮤니티 글만 받는다", async () => {
  const cookie = await login("bookmarker");
  const send = (body) => call(`${withLogin}/api/bookmarks`, { method: "POST", cookie, body });
  assert.equal((await send({ targetType: "restaurant", targetId: "sample-restaurant-1" })).status, 400);
  assert.equal((await send({ targetType: "post", targetId: "없는 글" })).status, 404);
});
