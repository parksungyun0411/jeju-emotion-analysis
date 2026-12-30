import { cookies } from "next/headers";
import { getServerSession, type NextAuthOptions } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import GoogleProvider from "next-auth/providers/google";
import KakaoProvider from "next-auth/providers/kakao";
import type { Adapter } from "next-auth/adapters";
import { prisma } from "@/lib/prisma";

// 키가 주입된 provider 만 등록한다. (키 없으면 로그인 버튼은 안내만 표시)
const providers: NextAuthOptions["providers"] = [];

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    })
  );
}

if (process.env.KAKAO_CLIENT_ID && process.env.KAKAO_CLIENT_SECRET) {
  providers.push(
    KakaoProvider({
      clientId: process.env.KAKAO_CLIENT_ID,
      clientSecret: process.env.KAKAO_CLIENT_SECRET,
    })
  );
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as Adapter,
  providers,
  session: { strategy: "database" },
  pages: {
    signIn: "/mypage",
  },
  callbacks: {
    async session({ session, user }) {
      if (session.user && user) {
        // user.id 를 세션에 노출.
        (session.user as { id?: string }).id = user.id;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

/** 로그인할 수 있는 구성인지. provider 하나 이상과 세션 시크릿이 있어야 한다. */
const authConfigured = providers.length > 0 && !!process.env.NEXTAUTH_SECRET;

/**
 * 로그인한 사용자의 id. 키가 없으면 getServerSession 이 예외를 내므로 비로그인으로 본다.
 * DB 를 읽지 못해 로그인했는지 알 수 없으면 예외를 낸다.
 */
export async function getSessionUserId(): Promise<string | undefined> {
  if (!authConfigured) return undefined;
  const session = await getServerSession(authOptions);
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (id) return id;

  // next-auth 는 세션을 읽다가 DB 오류가 나도 세션이 없다고만 답한다. 쿠키는 있는데 세션이 없으면
  // DB 를 직접 읽어, 만료된 세션인지 DB 오류인지 가린다.
  const hasCookie = (await cookies()).getAll().some((c) => c.name.endsWith("next-auth.session-token"));
  if (hasCookie) await prisma.session.findFirst({ select: { user: { select: { id: true } } } });
  return undefined;
}
