import type { Metadata } from "next";

// 화면이 클라이언트 컴포넌트라 제목은 여기서 정한다.
export const metadata: Metadata = { title: "마이페이지 - 탐라(Tamna)" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
