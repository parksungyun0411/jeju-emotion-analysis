import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import seed from "@/data/attractions.seed.json";
import { hasAccess, takeRateLimit } from "@/lib/guard";
import { readJson } from "@/lib/request";
import type { Attraction, RoutePlan, RoutePlanDay } from "@/lib/types";

const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = "claude-sonnet-5-6";

const MAX_SPOTS = 10;
const MAX_PREFS_LENGTH = 200;
const MAX_DAYS = 7;
const MAX_STOPS_PER_DAY = 20;
// SDK 기본값은 10분이라, Claude 가 답하지 않으면 화면이 그동안 멈춰 있는다.
const CLAUDE_TIMEOUT_MS = 90_000;
const TRANSPORTS = ["렌터카", "대중교통", "도보"];

const attractions = new Map((seed as Attraction[]).map((a) => [a.id, a]));

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

// 탭3: AI 여행경로 — 선택 장소 + 조건을 Claude 로 일정 생성. 키 없으면 mock.
export async function POST(req: Request) {
  // 코드를 맞혀 보는 요청도 세도록 접근 코드보다 먼저 센다.
  const retryAfter = takeRateLimit(req);
  if (retryAfter !== null) {
    return NextResponse.json(
      { error: "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }
  if (!hasAccess(req)) {
    return NextResponse.json({ error: "접근 코드가 필요합니다." }, { status: 401 });
  }

  const { body, error } = await readJson(req);
  if (error) return error;

  // 장소는 id 만 받는다. 이름과 주소는 시드에 있는 값만 프롬프트에 들어간다.
  const { spotIds, transport = "렌터카", prefs = "" } = body;
  if (!Array.isArray(spotIds) || spotIds.length === 0) {
    return badRequest("최소 1개 이상의 장소를 선택해 주세요.");
  }
  if (spotIds.length > MAX_SPOTS) {
    return badRequest(`장소는 ${MAX_SPOTS}곳까지 고를 수 있습니다.`);
  }
  const spots: Attraction[] = [];
  for (const id of new Set(spotIds)) {
    const spot = attractions.get(id);
    if (!spot) return badRequest("목록에 없는 장소입니다.");
    spots.push(spot);
  }
  if (typeof transport !== "string" || !TRANSPORTS.includes(transport)) {
    return badRequest(`이동수단은 ${TRANSPORTS.join(", ")} 중에서 골라 주세요.`);
  }
  if (typeof prefs !== "string" || prefs.length > MAX_PREFS_LENGTH) {
    return badRequest(`취향은 ${MAX_PREFS_LENGTH}자까지 적을 수 있습니다.`);
  }
  const days = Math.max(1, Math.min(MAX_DAYS, Math.trunc(Number(body.days)) || 1));

  // 키 없으면 mock 일정 (가까운 곳끼리 이어 일수로 균등 분배).
  if (!ANTHROPIC_KEY) {
    return NextResponse.json({
      ...mockPlan(spots, days, transport),
      notice: "예시 일정입니다. 서버에 ANTHROPIC_API_KEY를 넣으면 AI가 일정을 만듭니다.",
    });
  }

  try {
    // 요청 하나가 유료 호출 여러 번이 되지 않도록 SDK 의 자동 재시도를 끈다.
    const client = new Anthropic({ apiKey: ANTHROPIC_KEY, maxRetries: 0, timeout: CLAUDE_TIMEOUT_MS });
    const spotList = spots
      .map((s) => `- ${s.name} (${s.category}, ${s.address})`)
      .join("\n");

    const prompt = `당신은 제주도 여행 플래너입니다. 아래 선택된 장소들을 ${days}일 일정으로,
이동수단 "${transport}"${prefs ? `, 취향 "${prefs}"` : ""} 조건을 고려해 동선이 효율적인 일자별 일정으로 짜주세요.

선택 장소:
${spotList}

반드시 아래 JSON 스키마로만 응답하세요 (설명 텍스트 없이 JSON만):
{
  "summary": "전체 일정 요약 한 문장",
  "days": [
    { "day": 1, "title": "1일차 제목", "stops": [ { "name": "장소명", "time": "오전", "note": "팁" } ] }
  ]
}
장소명은 위 목록의 이름을 그대로 사용하세요.`;

    const msg = await client.messages.create({
      model: MODEL,
      // 이 모델은 답하기 전에 생각하는 토큰도 이 한도에서 쓴다.
      max_tokens: 8000,
      messages: [{ role: "user", content: prompt }],
    });

    const textBlock = msg.content.find((b) => b.type === "text");
    const raw = textBlock && "text" in textBlock ? textBlock.text : "";
    const plan = parseRoutePlan(JSON.parse(extractJson(raw)), spots);
    return NextResponse.json({ ...plan, mock: false });
  } catch (cause) {
    // Claude 실패 시에도 mock 으로 graceful degradation. 원인은 서버 로그에만 남긴다.
    console.error("AI 일정 생성 실패:", cause instanceof Error ? cause.message : cause);
    return NextResponse.json({
      ...mockPlan(spots, days, transport),
      notice: "AI 일정을 만들지 못해 예시 일정을 대신 보여 드립니다. 잠시 뒤 다시 시도해 주세요.",
    });
  }
}

// Claude 의 답에서 화면이 쓰는 필드만 타입과 길이를 확인해 옮긴다. 하나라도 어긋나면 예외를 낸다.
// 좌표는 답에 있어도 쓰지 않고, 고른 장소와 이름이 같을 때 시드의 값을 붙인다.
function parseRoutePlan(value: unknown, spots: Attraction[]): RoutePlan {
  const byName = new Map(spots.map((s) => [s.name, s]));
  const { summary, days } = asObject(value);
  if (!Array.isArray(days) || days.length === 0 || days.length > MAX_DAYS) throw invalid("days");
  return {
    summary: optionalText(summary, 500, "summary") ?? "",
    days: days.map((d: unknown, i): RoutePlanDay => {
      const { title, stops } = asObject(d);
      if (!Array.isArray(stops) || stops.length > MAX_STOPS_PER_DAY) throw invalid("stops");
      return {
        day: i + 1,
        title: optionalText(title, 100, "title"),
        stops: stops.map((s: unknown) => {
          const stop = asObject(s);
          const name = optionalText(stop.name, 100, "name");
          if (!name) throw invalid("name");
          return {
            name,
            lat: byName.get(name)?.lat,
            lng: byName.get(name)?.lng,
            time: optionalText(stop.time, 50, "time"),
            note: optionalText(stop.note, 500, "note"),
          };
        }),
      };
    }),
  };
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw invalid("JSON");
  return value as Record<string, unknown>;
}

function optionalText(value: unknown, maxLength: number, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > maxLength) throw invalid(field);
  return value;
}

function invalid(field: string) {
  return new Error(`Claude 응답의 ${field} 모양이 다릅니다.`);
}

function mockPlan(
  spots: Attraction[],
  days: number,
  transport: string
): RoutePlan {
  const ordered = orderByDistance(spots);
  // 장소가 날수보다 적으면 하루에 한 곳씩만 채운다.
  const dayCount = Math.min(days, ordered.length);
  const startOf = (d: number) => Math.ceil((d * ordered.length) / dayCount);
  const dayPlans: RoutePlanDay[] = [];
  for (let d = 0; d < dayCount; d++) {
    const slice = ordered.slice(startOf(d), startOf(d + 1));
    dayPlans.push({
      day: d + 1,
      title: `${d + 1}일차`,
      stops: slice.map((s, i) => ({
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        time: ["오전", "오후", "저녁"][Math.floor((i * 3) / slice.length)],
        note: s.description || s.category,
      })),
    });
  }
  return {
    summary: `선택한 ${spots.length}곳을 ${dayCount}일 동안 ${withRo(transport)} 둘러보는 예시 일정입니다.`,
    days: dayPlans,
    mock: true,
  };
}

// 받침이 없거나 ㄹ 받침이면 "로", 나머지는 "으로".
function withRo(word: string): string {
  const final = (word.charCodeAt(word.length - 1) - 0xac00) % 28;
  return word + (final === 0 || final === 8 ? "로" : "으로");
}

// 첫 장소에서 시작해 남은 곳 가운데 가장 가까운 곳을 차례로 잇는다.
function orderByDistance(spots: Attraction[]): Attraction[] {
  const rest = [...spots];
  const ordered = rest.splice(0, 1);
  while (rest.length > 0) {
    const from = ordered[ordered.length - 1];
    const distances = rest.map((s) => distance(from, s));
    ordered.push(...rest.splice(distances.indexOf(Math.min(...distances)), 1));
  }
  return ordered;
}

// 순서 비교용 평면 근사. 제주 위도에서 경도 1도는 위도 1도의 약 0.83배 거리다.
function distance(a: Attraction, b: Attraction): number {
  return Math.hypot(a.lat - b.lat, (a.lng - b.lng) * 0.83);
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text;
}
