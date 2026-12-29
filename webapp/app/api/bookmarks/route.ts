import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// POST /api/bookmarks — 북마크 토글 (로그인 가드). 지금은 커뮤니티 글만 받는다.
export async function POST(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  let body: { targetType?: string; targetId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const { targetType, targetId } = body;
  if (targetType !== "post" || typeof targetId !== "string") {
    return NextResponse.json({ error: "커뮤니티 글만 북마크할 수 있습니다." }, { status: 400 });
  }

  // Bookmark 는 대상을 외래 키로 묶지 않으므로 글이 있는지 직접 확인한다.
  const post = await prisma.post.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!post) {
    return NextResponse.json({ error: "글을 찾을 수 없습니다." }, { status: 404 });
  }

  const key = { userId, targetType, targetId };
  const { count } = await prisma.bookmark.deleteMany({ where: key });
  if (count === 0) {
    await prisma.bookmark.create({ data: key });
  }
  return NextResponse.json({ bookmarked: count === 0 });
}
