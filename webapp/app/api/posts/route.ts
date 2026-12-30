import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import { dbReadFailed, dbWriteFailed, prisma } from "@/lib/prisma";
import { readJson } from "@/lib/request";
import { POST_CATEGORIES } from "@/lib/types";

const MAX_TITLE_LENGTH = 100;
const MAX_BODY_LENGTH = 5000;

// GET /api/posts?category= — 목록
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const category = searchParams.get("category");

  try {
    const posts = await prisma.post.findMany({
      where: category && category !== "전체" ? { category } : undefined,
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        author: { select: { name: true, image: true } },
        _count: { select: { comments: true, likes: true } },
      },
    });
    return NextResponse.json({ posts });
  } catch {
    return dbReadFailed();
  }
}

// POST /api/posts — 작성 (로그인 가드)
export async function POST(req: Request) {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const { body, error } = await readJson(req);
    if (error) return error;

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const content = typeof body.body === "string" ? body.body.trim() : "";
    const category = body.category ?? "질문";
    if (!title || !content) {
      return NextResponse.json({ error: "제목과 내용을 입력해 주세요." }, { status: 400 });
    }
    if (title.length > MAX_TITLE_LENGTH || content.length > MAX_BODY_LENGTH) {
      return NextResponse.json(
        { error: `제목은 ${MAX_TITLE_LENGTH}자, 내용은 ${MAX_BODY_LENGTH}자까지 쓸 수 있습니다.` },
        { status: 400 }
      );
    }
    if (typeof category !== "string" || !POST_CATEGORIES.includes(category)) {
      return NextResponse.json({ error: "없는 분류입니다." }, { status: 400 });
    }

    const post = await prisma.post.create({
      data: { title, body: content, category, authorId: userId },
    });
    return NextResponse.json({ post }, { status: 201 });
  } catch {
    return dbWriteFailed();
  }
}
