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

/** 로그인한 사용자의 id. 키가 없으면 getServerSession 이 예외를 내므로 비로그인으로 본다. */
export async function getSessionUserId(): Promise<string | undefined> {
  if (!authConfigured) return undefined;
  const session = await getServerSession(authOptions);
  return (session?.user as { id?: string } | undefined)?.id;
}
