"use client";

import { useEffect, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";

// 키 주입 여부는 빌드 시 알 수 없으므로 서버에 구성된 provider 를 받아 그 버튼만 보여준다.
// 키가 전혀 없거나 NEXTAUTH_SECRET 이 없으면 안내 문구를 보여준다.
// next-auth 의 getProviders 는 요청 실패와 "구성된 것이 없음"을 모두 null 로 답해, 목록을 직접 받는다.

export function AuthButtons() {
  const { data: session, status } = useSession();
  // undefined 는 불러오는 중, null 은 불러오지 못함, 빈 배열은 구성된 provider 없음.
  const [providers, setProviders] = useState<string[] | null>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/providers")
      // 시크릿이 없으면 500 으로 답한다. 이때도 로그인할 수 없는 구성이다.
      .then(async (res) => setProviders(res.ok ? Object.keys(await res.json()) : []))
      .catch(() => setProviders(null));

    // 로그인에 실패하면 next-auth 가 ?error= 를 붙여 이 화면으로 돌려보낸다.
    const code = new URLSearchParams(window.location.search).get("error");
    if (code === "OAuthAccountNotLinked") {
      setError("같은 이메일로 이미 가입한 계정이 있습니다. 처음 가입한 방법으로 로그인해 주세요.");
    } else if (code) {
      setError("로그인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    }
  }, []);

  if (status === "loading") {
    return <p role="status" className="text-sm text-slate-500">불러오는 중…</p>;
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
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-jeju-light text-xl" aria-hidden>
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
          onClick={() =>
            signOut().catch(() => setError("로그아웃하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요."))
          }
          className="w-full rounded-lg border border-slate-200 py-2.5 text-sm font-semibold text-slate-600"
        >
          로그아웃
        </button>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      </div>
    );
  }

  if (providers === undefined) {
    return <p role="status" className="text-sm text-slate-500">불러오는 중…</p>;
  }

  if (providers === null) {
    return (
      <p role="alert" className="text-center text-sm text-red-600">
        로그인 방법을 불러오지 못했습니다. 연결을 확인한 뒤 새로고침해 주세요.
      </p>
    );
  }

  if (providers.length === 0) {
    return (
      <p className="text-center text-sm text-slate-500">
        로그인 키가 설정되지 않아 로그인을 쓸 수 없습니다. OAuth 키(GOOGLE/KAKAO)와
        NEXTAUTH_SECRET 를 설정하면 로그인 버튼이 표시됩니다.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {providers.includes("google") ? (
        <button
          onClick={() => signIn("google")}
          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700"
        >
          Google 로 로그인
        </button>
      ) : null}
      {providers.includes("kakao") ? (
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
