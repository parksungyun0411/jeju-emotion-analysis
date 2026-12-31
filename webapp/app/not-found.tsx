import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "페이지를 찾을 수 없습니다 - 탐라(Tamna)" };

export default function NotFound() {
  return (
    <div>
      <PageHeader title="페이지를 찾을 수 없습니다" />
      <p className="p-4 text-sm text-slate-600">
        주소를 확인하거나{" "}
        <Link href="/" className="font-medium text-jeju-dark underline">
          처음 화면으로
        </Link>{" "}
        가 주세요.
      </p>
    </div>
  );
}
