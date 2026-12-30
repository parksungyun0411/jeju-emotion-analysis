import { NextResponse } from "next/server";
import { readJson } from "@/lib/request";

const ML_BASE = process.env.ML_SERVICE_URL || "http://127.0.0.1:8000";
const MAX_TEXT_LENGTH = 1000;

// 탭1: 제주어 감정분석 — FastAPI(/api/emotion) 프록시.
export async function POST(req: Request) {
  const { body, error } = await readJson(req);
  if (error) return error;

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json({ error: "문장을 입력해 주세요." }, { status: 400 });
  }
  if (text.length > MAX_TEXT_LENGTH) {
    return NextResponse.json(
      { error: `문장은 ${MAX_TEXT_LENGTH}자까지 넣을 수 있습니다.` },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(`${ML_BASE}/api/emotion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });

    if (res.status === 503) {
      return NextResponse.json(
        { error: "감정 모델 파일이 없어 감정 분석을 쓸 수 없습니다.", unavailable: true },
        { status: 503 }
      );
    }
    if (!res.ok) {
      return NextResponse.json({ error: "감정 분석에 실패했습니다." }, { status: res.status });
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      {
        error: "ML 서비스에 연결할 수 없습니다. 서비스가 켜져 있는지 확인해 주세요.",
        unavailable: true,
      },
      { status: 503 }
    );
  }
}
