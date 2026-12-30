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

/** 겹친 요청이 먼저 만들었거나(P2002) 먼저 지워서(P2025) 난 오류인지. */
export function isAlreadyToggled(cause: unknown): boolean {
  return (
    cause instanceof Prisma.PrismaClientKnownRequestError &&
    (cause.code === "P2002" || cause.code === "P2025")
  );
}
