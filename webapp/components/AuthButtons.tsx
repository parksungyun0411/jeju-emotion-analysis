"use client";

import { useEffect, useState } from "react";
import { getProviders, signIn, signOut, useSession } from "next-auth/react";

// 키 주입 여부는 빌드 시 알 수 없으므로 서버에 구성된 provider 를 받아 그 버튼만 보여준다.
// 키가 전혀 없거나 NEXTAUTH_SECRET 이 없으면 안내 문구를 보여준다.

export function AuthButtons() {
  const { data: session, status } = useSession();
  // undefined 는 불러오는 중, null 은 구성된 provider 없음.
  const [providers, setProviders] = useState<Awaited<ReturnType<typeof getProviders>>>();

  useEffect(() => {
    getProviders().then(setProviders);
  }, []);

  if (status === "loading") {
    return <p className="text-sm text-slate-400">불러오는 중…</p>;
  }

  if (session?.user) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          {session.user.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={session.user.image}
              alt={session.user.name ?? "프로필"}
              className="h-12 w-12 rounded-full"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-jeju-light text-xl">
              👤
            </div>
          )}
          <div>
            <p className="font-semibold text-slate-800">
              {session.user.name ?? "사용자"}
            </p>
            <p className="text-xs text-slate-500">{session.user.email}</p>
          </div>
        </div>
        <button
          onClick={() => signOut()}
          className="w-full rounded-lg border border-slate-200 py-2.5 text-sm font-semibold text-slate-600"
        >
          로그아웃
        </button>
      </div>
    );
  }

  if (providers === undefined) {
    return <p className="text-sm text-slate-400">불러오는 중…</p>;
  }

  if (!providers) {
    return (
      <p className="text-center text-sm text-slate-500">
        로그인 키가 설정되지 않아 로그인을 쓸 수 없습니다. OAuth 키(GOOGLE/KAKAO)와
        NEXTAUTH_SECRET 를 설정하면 로그인 버튼이 표시됩니다.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {providers.google ? (
        <button
          onClick={() => signIn("google")}
          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700"
        >
          Google 로 로그인
        </button>
      ) : null}
      {providers.kakao ? (
        <button
          onClick={() => signIn("kakao")}
          className="w-full rounded-lg bg-[#FEE500] py-2.5 text-sm font-semibold text-[#191600]"
        >
          Kakao 로 로그인
        </button>
      ) : null}
    </div>
  );
}
