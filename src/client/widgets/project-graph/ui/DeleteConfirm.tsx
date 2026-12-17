"use client";

import { Modal } from "@/client/shared/ui/Modal";

/** What Delete or Backspace is about to do, asked before it happens. */
export interface DeleteRequest {
  title: string;
  message: string;
  confirm: string;
  run: () => void;
}

interface DeleteConfirmProps {
  request: DeleteRequest;
  onClose: () => void;
}

export function DeleteConfirm({ request, onClose }: DeleteConfirmProps) {
  return (
    <Modal label={request.title} onClose={onClose}>
      <h2 className="text-[15px] font-semibold">{request.title}</h2>
      <p className="text-[14px] break-keep text-fg">{request.message}</p>
      <div className="flex justify-end gap-2">
        {/* 취소 holds the focus: a stray Enter or Space after Delete must not delete. */}
        <button type="button" autoFocus onClick={onClose} className="rounded-md px-3 py-1.5 text-[13px] text-muted hover:bg-tint hover:text-fg">
          취소
        </button>
        <button
          type="button"
          onClick={() => {
            request.run();
            onClose();
          }}
          className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-accent-ink"
        >
          {request.confirm}
        </button>
      </div>
    </Modal>
  );
}
