import { NextResponse } from "next/server";
import { Prisma, PrismaClient } from "@prisma/client";

// 개발 환경 HMR 시 다중 인스턴스 방지용 싱글톤.
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** DB 를 읽지 못했을 때의 응답. 원인은 위의 log 설정에 따라 Prisma 가 서버 로그에 남긴다. */
export function dbReadFailed() {
  return NextResponse.json(
    { error: "내용을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요." },
    { status: 503 }
  );
}

/** DB 에 저장하지 못했을 때의 응답. 원인은 마찬가지로 Prisma 가 서버 로그에 남긴다. */
export function dbWriteFailed() {
  return NextResponse.json(
    { error: "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요." },
    { status: 503 }
  );
}

/** 겹친 요청이 먼저 만들었거나(P2002) 먼저 지워서(P2025) 난 오류인지. */
export function isAlreadyToggled(cause: unknown): boolean {
  return (
    cause instanceof Prisma.PrismaClientKnownRequestError &&
    (cause.code === "P2002" || cause.code === "P2025")
  );
}
