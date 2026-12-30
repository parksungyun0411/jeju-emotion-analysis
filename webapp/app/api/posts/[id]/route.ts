import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { dbReadFailed, prisma } from "@/lib/prisma";

// GET /api/posts/[id] — 상세 (댓글, 로그인했으면 내 좋아요·북마크 여부 포함)
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        author: { select: { name: true, image: true } },
        comments: {
          orderBy: { createdAt: "asc" },
          include: { author: { select: { name: true, image: true } } },
        },
        _count: { select: { likes: true } },
      },
    });
    if (!post) {
      return NextResponse.json({ error: "글을 찾을 수 없습니다." }, { status: 404 });
    }
    const userId = await getSessionUserId();
    const liked = !!userId && (await prisma.like.count({ where: { userId, postId: id } })) > 0;
    const bookmarked =
      !!userId &&
      (await prisma.bookmark.count({
        where: { userId, targetType: "post", targetId: id },
      })) > 0;
    return NextResponse.json({ post, liked, bookmarked });
  } catch {
    return dbReadFailed();
  }
}
