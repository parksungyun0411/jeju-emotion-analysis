import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { dbReadFailed, prisma } from "@/lib/prisma";

// GET /api/me/posts — 내 글 목록 (로그인 가드)
export async function GET() {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const posts = await prisma.post.findMany({
      where: { authorId: userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        category: true,
        createdAt: true,
        likeCount: true,
      },
    });
    return NextResponse.json({ posts });
  } catch {
    return dbReadFailed();
  }
}
