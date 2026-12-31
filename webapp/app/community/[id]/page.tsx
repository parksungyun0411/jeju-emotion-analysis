"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { PageHeader } from "@/components/PageHeader";

interface CommentItem {
  id: string;
  body: string;
  createdAt: string;
  author: { name: string | null } | null;
}
interface PostDetail {
  id: string;
  title: string;
  body: string;
  category: string;
  createdAt: string;
  likeCount: number;
  author: { name: string | null } | null;
  comments: CommentItem[];
  _count: { likes: number };
}

export default function PostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { data: session } = useSession();
  const [post, setPost] = useState<PostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [bookmarked, setBookmarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/posts/${id}`);
      const data = await res.json();
      if (res.ok) {
        setPost(data.post);
        setLikeCount(data.post.likeCount ?? data.post._count?.likes ?? 0);
        setLiked(data.liked);
        setBookmarked(data.bookmarked);
      } else {
        setError(data.error || "글을 불러오지 못했습니다.");
      }
    } catch {
      setError("글을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // 보내는 동안 버튼을 잠그고, 실패하면 알린 뒤 반드시 푼다. disabled 로 잠그면 초점이 사라지므로 쓰지 않는다.
  async function send(url: string, body: object, onOk: (res: Response) => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setResult("");
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) await onOk(res);
      else alert((await res.json()).error || "저장하지 못했습니다.");
    } catch {
      alert("저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  async function submitComment() {
    if (!comment.trim()) return;
    await send(`/api/posts/${id}/comments`, { body: comment }, async (res) => {
      const { comment: added } = await res.json();
      setPost((p) => p && { ...p, comments: [...p.comments, added] });
      setComment("");
      setResult("댓글을 등록했습니다.");
    });
  }

  async function toggleLike() {
    await send(`/api/posts/${id}/like`, {}, async (res) => {
      const data = await res.json();
      setLiked(data.liked);
      setLikeCount(data.likeCount);
      setResult(data.liked ? "좋아요를 눌렀습니다." : "좋아요를 취소했습니다.");
    });
  }

  async function toggleBookmark() {
    await send("/api/bookmarks", { targetType: "post", targetId: id }, async (res) => {
      const { bookmarked } = await res.json();
      setBookmarked(bookmarked);
      setResult(bookmarked ? "북마크했습니다." : "북마크를 취소했습니다.");
    });
  }

  if (loading) {
    return (
      <div>
        <PageHeader title="게시글" />
        <p role="status" className="py-12 text-center text-sm text-slate-500">불러오는 중…</p>
      </div>
    );
  }

  if (!post) {
    return (
      <div>
        <PageHeader title="게시글" />
        <div className="py-12 text-center">
          <p role="alert" className="text-sm text-slate-500">{error}</p>
          <Link href="/community" className="mt-2 inline-block text-sm text-jeju">
            목록으로
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="게시글" />
      <p role="status" className="sr-only">{result}</p>
      <div className="p-4">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-jeju-light px-2 py-0.5 text-[10px] font-medium text-jeju-dark">
            {post.category}
          </span>
          <span className="text-[11px] text-slate-500">
            {new Date(post.createdAt).toLocaleString("ko-KR")}
          </span>
        </div>
        <h1 className="mt-2 text-xl font-bold text-slate-800">{post.title}</h1>
        <p className="mt-1 text-xs text-slate-500">{post.author?.name ?? "익명"}</p>
        <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
          {post.body}
        </p>

        <div className="mt-5 flex gap-2">
          <button
            onClick={toggleLike}
            aria-disabled={busy}
            aria-pressed={liked}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold aria-disabled:opacity-50 ${
              liked ? "border-jeju text-jeju" : "border-slate-200 text-slate-600"
            }`}
          >
            <span aria-hidden>{liked ? "❤️" : "🤍"}</span> 좋아요 {likeCount}
          </button>
          <button
            onClick={toggleBookmark}
            aria-disabled={busy}
            aria-pressed={bookmarked}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold aria-disabled:opacity-50 ${
              bookmarked ? "border-jeju text-jeju" : "border-slate-200 text-slate-600"
            }`}
          >
            🔖 {bookmarked ? "북마크됨" : "북마크"}
          </button>
        </div>
      </div>

      {/* 댓글 */}
      <div className="border-t border-slate-100 p-4">
        <p className="mb-3 text-sm font-semibold text-slate-600">
          댓글 {post.comments.length}
        </p>
        <ul className="space-y-3">
          {post.comments.map((c) => (
            <li key={c.id} className="rounded-lg bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  {c.author?.name ?? "익명"}
                </span>
                <span className="text-[10px] text-slate-500">
                  {new Date(c.createdAt).toLocaleDateString("ko-KR")}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-700">{c.body}</p>
            </li>
          ))}
          {post.comments.length === 0 ? (
            <li className="text-center text-xs text-slate-500">
              첫 댓글을 남겨보세요.
            </li>
          ) : null}
        </ul>

        {session?.user ? (
          <div className="mt-4 flex gap-2">
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-label="댓글"
              placeholder="댓글 입력"
              maxLength={1000}
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-jeju"
              // 한글을 조합하는 중의 Enter 는 글자를 확정하는 키라서 보내지 않는다.
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submitComment()}
            />
            <button
              onClick={submitComment}
              aria-disabled={busy}
              className="rounded-lg bg-jeju px-4 text-sm font-semibold text-white aria-disabled:opacity-50"
            >
              등록
            </button>
          </div>
        ) : (
          <Link
            href="/mypage"
            className="mt-4 block rounded-lg border border-jeju py-2.5 text-center text-sm font-semibold text-jeju"
          >
            로그인하고 댓글 달기
          </Link>
        )}
      </div>
    </div>
  );
}
