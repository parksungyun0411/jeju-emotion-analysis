import { createHash, timingSafeEqual } from "node:crypto";

// 유료 API 를 부르는 /api/route 의 호출 제한과 접근 코드.

const WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_LIMIT = 10;
const MAX_TRACKED_IPS = 10_000;

const hits = new Map<string, { count: number; resetAt: number }>();

/**
 * IP 마다 10분에 ROUTE_RATE_LIMIT 번(1 이상이 아니면 10번)까지 센다.
 * 넘으면 기다릴 초를, 아니면 null 을 돌려준다. 횟수는 이 프로세스의 메모리에만 있다.
 */
export function takeRateLimit(req: Request): number | null {
  const now = Date.now();
  const configured = Number(process.env.ROUTE_RATE_LIMIT);
  const limit = configured >= 1 ? configured : DEFAULT_LIMIT;
  // 프록시는 자기가 본 주소를 뒤에 덧붙이므로, 부르는 쪽이 고를 수 없는 값은 마지막 것뿐이다.
  const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";

  let entry = hits.get(ip);
  if (!entry || entry.resetAt <= now) {
    // 세기 시작한 순서로 들어 있으므로 앞에서부터 끝난 것을, 그래도 꽉 찼으면 가장 오래된 것을 지운다.
    hits.delete(ip);
    for (const [key, { resetAt }] of hits) {
      if (resetAt > now && hits.size < MAX_TRACKED_IPS) break;
      hits.delete(key);
    }
    entry = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, entry);
  }
  if (entry.count >= limit) return Math.ceil((entry.resetAt - now) / 1000);
  entry.count += 1;
  return null;
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/**
 * x-access-code 헤더가 ROUTE_ACCESS_CODE 와 같은지 본다. 코드를 정하지 않았으면 모두 통과한다.
 * 헤더에는 한글을 넣을 수 없어 URL 인코딩한 값을 받는다.
 */
export function hasAccess(req: Request): boolean {
  const code = process.env.ROUTE_ACCESS_CODE;
  if (!code) return true;
  return timingSafeEqual(
    digest(req.headers.get("x-access-code") ?? ""),
    digest(encodeURIComponent(code))
  );
}
