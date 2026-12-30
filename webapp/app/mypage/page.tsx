"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { PageHeader } from "@/components/PageHeader";
import { AuthButtons } from "@/components/AuthButtons";

interface MyPost {
  id: string;
  title: string;
  category: string;
  createdAt: string;
  likeCount: number;
}

interface MyComment {
  id: string;
  body: string;
  createdAt: string;
  post: { id: string; title: string };
}

export default function MyPage() {
  const { data: session, status } = useSession();
  const [myPosts, setMyPosts] = useState<MyPost[]>([]);
  const [myComments, setMyComments] = useState<MyComment[]>([]);
  const [bookmarks, setBookmarks] = useState<MyPost[]>([]);
  const [failed, setFailed] = useState<string[]>([]);

  useEffect(() => {
    if (!session?.user) return;
    setFailed([]);
    const load = (name: string, apply: (data: { posts: MyPost[]; comments: MyComment[] }) => void) =>
      fetch(`/api/me/${name}`)
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          apply(await r.json());
        })
        .catch(() => setFailed((names) => [...names, name]));
    load("posts", (d) => setMyPosts(d.posts));
    load("comments", (d) => setMyComments(d.comments));
    load("bookmarks", (d) => setBookmarks(d.posts));
  }, [session]);

  return (
    <div>
      <PageHeader title="마이페이지" />

      <div className="space-y-5 p-4">
        {/* 프로필 / 로그인 */}
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          {status === "loading" ? (
            <p role="status" className="text-sm text-slate-500">불러오는 중…</p>
          ) : (
            <AuthButtons />
          )}
        </section>

        {session?.user ? (
          <>
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-600">내 글</h2>
              {failed.includes("posts") ? (
                <LoadFailed />
              ) : (
                <PostList posts={myPosts} empty="아직 작성한 글이 없습니다." />
              )}
            </section>

            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-600">내 댓글</h2>
              {failed.includes("comments") ? (
                <LoadFailed />
              ) : myComments.length === 0 ? (
                <p className="rounded-xl bg-white p-4 text-center text-sm text-slate-500 shadow-sm">
                  아직 작성한 댓글이 없습니다.
                </p>
              ) : (
                <ul className="space-y-2">
                  {myComments.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/community/${c.post.id}`}
                        className="block rounded-xl bg-white p-3 shadow-sm"
                      >
                        <p className="text-sm text-slate-800">{c.body}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {c.post.title} · {new Date(c.createdAt).toLocaleDateString("ko-KR")}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-600">북마크한 글</h2>
              {failed.includes("bookmarks") ? (
                <LoadFailed />
              ) : (
                <PostList posts={bookmarks} empty="아직 북마크한 글이 없습니다." />
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

function LoadFailed() {
  return (
    <p role="alert" className="rounded-xl bg-white p-4 text-center text-sm text-slate-500 shadow-sm">
      불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
    </p>
  );
}

function PostList({ posts, empty }: { posts: MyPost[]; empty: string }) {
  if (posts.length === 0) {
    return (
      <p className="rounded-xl bg-white p-4 text-center text-sm text-slate-500 shadow-sm">
        {empty}
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {posts.map((p) => (
        <li key={p.id}>
          <Link
            href={`/community/${p.id}`}
            className="block rounded-xl bg-white p-3 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-jeju-light px-2 py-0.5 text-[10px] font-medium text-jeju-dark">
                {p.category}
              </span>
              <span className="text-[11px] text-slate-500">
                {new Date(p.createdAt).toLocaleDateString("ko-KR")}
              </span>
            </div>
            <p className="mt-1 font-medium text-slate-800">{p.title}</p>
            <p className="mt-0.5 text-xs text-slate-500">❤️ {p.likeCount}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
