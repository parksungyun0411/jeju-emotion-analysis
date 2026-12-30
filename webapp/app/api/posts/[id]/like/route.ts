import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { dbWriteFailed, isAlreadyToggled, prisma } from "@/lib/prisma";

// POST /api/posts/[id]/like — 좋아요 토글 (로그인 가드)
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const { id } = await params;
    const target = await prisma.post.findUnique({ where: { id }, select: { id: true } });
    if (!target) {
      return NextResponse.json({ error: "글을 찾을 수 없습니다." }, { status: 404 });
    }

    const findLike = () =>
      prisma.like.findUnique({ where: { userId_postId: { userId, postId: id } } });
    const existing = await findLike();

    // Like 행과 Post.likeCount 를 한 트랜잭션으로 묶어 한쪽만 반영되지 않게 한다.
    try {
      if (existing) {
        await prisma.$transaction([
          prisma.like.delete({ where: { id: existing.id } }),
          prisma.post.update({
            where: { id },
            data: { likeCount: { decrement: 1 } },
          }),
        ]);
      } else {
        await prisma.$transaction([
          prisma.like.create({ data: { userId, postId: id } }),
          prisma.post.update({
            where: { id },
            data: { likeCount: { increment: 1 } },
          }),
        ]);
      }
    } catch (cause) {
      if (!isAlreadyToggled(cause)) throw cause;
    }

    // 겹친 요청이 바꿨을 수 있으므로 현재 상태를 다시 읽어 돌려준다.
    const [like, post] = await prisma.$transaction([
      findLike(),
      prisma.post.findUnique({ where: { id }, select: { likeCount: true } }),
    ]);
    return NextResponse.json({ liked: like !== null, likeCount: post?.likeCount ?? 0 });
  } catch {
    return dbWriteFailed();
  }
}
