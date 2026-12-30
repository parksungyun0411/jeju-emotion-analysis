import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { dbWriteFailed, prisma } from "@/lib/prisma";
import { readJson } from "@/lib/request";

const MAX_COMMENT_LENGTH = 1000;

// POST /api/posts/[id]/comments — 댓글 작성 (로그인 가드)
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const { id } = await params;
    const { body, error } = await readJson(req);
    if (error) return error;

    const content = typeof body.body === "string" ? body.body.trim() : "";
    if (!content) {
      return NextResponse.json({ error: "댓글 내용을 입력해 주세요." }, { status: 400 });
    }
    if (content.length > MAX_COMMENT_LENGTH) {
      return NextResponse.json(
        { error: `댓글은 ${MAX_COMMENT_LENGTH}자까지 쓸 수 있습니다.` },
        { status: 400 }
      );
    }

    const post = await prisma.post.findUnique({ where: { id }, select: { id: true } });
    if (!post) {
      return NextResponse.json({ error: "글을 찾을 수 없습니다." }, { status: 404 });
    }

    const comment = await prisma.comment.create({
      data: { body: content, postId: id, authorId: userId },
      include: { author: { select: { name: true, image: true } } },
    });
    return NextResponse.json({ comment }, { status: 201 });
  } catch {
    return dbWriteFailed();
  }
}
