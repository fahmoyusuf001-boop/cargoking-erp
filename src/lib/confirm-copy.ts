export type ConfirmKind = "delete" | "purge" | "request" | "refuse" | "reject" | "approve" | "restore" | "save" | "add" | "remove" | "reassign" | "undo" | "other";

export function confirmKind(decision: string): ConfirmKind {
  const text = decision.toLowerCase();
  if (/\bundo\b/.test(text)) return "undo";
  if (/add role/.test(text)) return "add";
  if (/remove role/.test(text)) return "remove";
  if (/reassign/.test(text)) return "reassign";
  if (/request deletion/.test(text)) return "request";
  if (/permanently delete/.test(text)) return "purge";
  if (/\brefuse\b/.test(text)) return "refuse";
  if (/\brestore\b/.test(text)) return "restore";
  if (/\b(delete|erase)\b/.test(text)) return "delete";
  if (/\breject\b/.test(text)) return "reject";
  if (/\bapprove\b/.test(text)) return "approve";
  if (/\bsave\b/.test(text)) return "save";
  return "other";
}

export function confirmCopy(decision: string, subject: string): {
  kind: ConfirmKind;
  prompt: string;
  reasonLabel: string | null;
  confirmLabel: string;
  danger: boolean;
} {
  const kind = confirmKind(decision);
  if (kind === "delete") {
    return {
      kind,
      prompt: `Are you sure you want to delete ${subject}?`,
      reasonLabel: "Reason for deleting",
      confirmLabel: "Delete",
      danger: true,
    };
  }
  if (kind === "reject") {
    return {
      kind,
      prompt: `Are you sure you want to reject ${subject}?`,
      reasonLabel: "Reason",
      confirmLabel: "Reject",
      danger: false,
    };
  }
  if (kind === "purge") {
    return {
      kind,
      prompt: `Are you sure you want to permanently delete ${subject}?`,
      reasonLabel: null,
      confirmLabel: "Permanently delete",
      danger: true,
    };
  }
  if (kind === "request") {
    return {
      kind,
      prompt: `Are you sure you want to request deletion of ${subject}?`,
      reasonLabel: "Reason",
      confirmLabel: "Request deletion",
      danger: false,
    };
  }
  if (kind === "refuse") {
    return {
      kind,
      prompt: `Are you sure you want to refuse deletion of ${subject}?`,
      reasonLabel: "Reason",
      confirmLabel: "Refuse",
      danger: false,
    };
  }
  if (kind === "restore") {
    return {
      kind,
      prompt: `Are you sure you want to restore ${subject}?`,
      reasonLabel: null,
      confirmLabel: "Restore",
      danger: false,
    };
  }
  if (kind === "approve") {
    return {
      kind,
      prompt: `Are you sure you want to approve ${subject}?`,
      reasonLabel: null,
      confirmLabel: "Approve",
      danger: false,
    };
  }
  if (kind === "save") {
    return { kind, prompt: `Are you sure you want to save ${subject}?`, reasonLabel: null, confirmLabel: "Save", danger: false };
  }
  if (kind === "add") {
    return { kind, prompt: `Are you sure you want to add a role for ${subject}?`, reasonLabel: null, confirmLabel: "Add role", danger: false };
  }
  if (kind === "remove") {
    return { kind, prompt: `Are you sure you want to remove the role ${subject}?`, reasonLabel: null, confirmLabel: "Remove role", danger: false };
  }
  if (kind === "reassign") {
    return { kind, prompt: `Are you sure you want to reassign the clients of ${subject}?`, reasonLabel: null, confirmLabel: "Reassign clients", danger: false };
  }
  if (kind === "undo") {
    return { kind, prompt: `Are you sure you want to undo the loading confirmation for ${subject}?`, reasonLabel: "Reason (at least 8 characters)", confirmLabel: "Undo", danger: true };
  }
  return { kind, prompt: `Are you sure you want to continue for ${subject}?`, reasonLabel: null, confirmLabel: "Confirm", danger: false };
}
