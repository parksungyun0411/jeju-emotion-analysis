"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** 아래에서 올라오는 창. showModal 이 초점을 안에 가두고, 닫으면 연 자리로 돌려준다. Escape 로도 닫힌다. */
export function BottomSheet({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onClose={onClose}
      // 내용이 창을 꽉 채우므로 dialog 자체가 눌렸으면 바깥(backdrop)을 누른 것이다.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white shadow-2xl backdrop:bg-black/40"
    >
      {open ? (
        <div className="p-4 pb-6">
          <div className="mb-1 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600"
            >
              닫기
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
