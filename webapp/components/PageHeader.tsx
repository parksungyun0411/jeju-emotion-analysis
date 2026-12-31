import type { ReactNode } from "react";

// children 은 제목과 함께 위에 붙어 있는 검색이나 분류 단추다.
export function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    // 가로로 눕힌 휴대폰처럼 낮은 화면에서는 내용을 가리지 않게 붙이지 않는다.
    <div className="top-0 z-30 [@media(min-height:30rem)]:sticky">
      <header className="border-b border-slate-200 bg-jeju px-4 py-3 text-white">
        <h1 className="text-lg font-bold">{title}</h1>
        {subtitle ? <p className="text-xs text-jeju-light">{subtitle}</p> : null}
      </header>
      {children}
    </div>
  );
}
