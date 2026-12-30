import { NextResponse } from "next/server";

const MAX_BODY_BYTES = 64 * 1024;

type JsonBody =
  | { body: Record<string, unknown>; error?: undefined }
  | { body?: undefined; error: NextResponse };

/** 본문을 JSON 객체로 읽는다. 64KB 를 넘으면 끝까지 읽지 않고 413, 객체가 아니면 400 응답을 준다. */
export async function readJson(req: Request): Promise<JsonBody> {
  const tooLarge = () => ({
    error: NextResponse.json({ error: "내용이 너무 깁니다." }, { status: 413 }),
  });
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) return tooLarge();

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = req.body?.getReader();
    for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
      size += part.value.byteLength;
      if (size > MAX_BODY_BYTES) return tooLarge();
      chunks.push(part.value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return { body };
  } catch {
    // JSON 이 아니면 아래의 400 으로 답한다.
  }
  return { error: NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 }) };
}
