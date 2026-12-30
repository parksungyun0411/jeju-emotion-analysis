import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { dbReadFailed, prisma } from "@/lib/prisma";

// GET /api/me/comments — 내 댓글 목록 (로그인 가드)
export async function GET() {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const comments = await prisma.comment.findMany({
      where: { authorId: userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        body: true,
        createdAt: true,
        post: { select: { id: true, title: true } },
      },
    });
    return NextResponse.json({ comments });
  } catch {
    return dbReadFailed();
  }
}
