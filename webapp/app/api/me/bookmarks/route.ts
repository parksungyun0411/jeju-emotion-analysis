import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET /api/me/bookmarks — 북마크한 글 목록, 최근에 담은 순 (로그인 가드)
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  try {
    const bookmarks = await prisma.bookmark.findMany({
      where: { userId, targetType: "post" },
      orderBy: { createdAt: "desc" },
      select: { targetId: true },
    });
    const ids = bookmarks.map((b) => b.targetId);
    const posts = await prisma.post.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, category: true, createdAt: true, likeCount: true },
    });
    posts.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return NextResponse.json({ posts });
  } catch {
    return NextResponse.json({ posts: [] });
  }
}
