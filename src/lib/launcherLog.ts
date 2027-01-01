import { invoke } from "@tauri-apps/api/core";

type UiFailure = "render" | "script" | "promise" | "update_check" | "update_install";

function safeReason(error: unknown) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError": return "permission_denied";
      case "NotFoundError": return "file_not_found";
      case "TimeoutError": return "timed_out";
      case "NetworkError": return "network";
    }
  }
  if (error instanceof TypeError) return "script_type";
  if (error instanceof ReferenceError) return "script_reference";
  if (error instanceof SyntaxError) return "script_syntax";
  return "unknown";
}

export function recordUiFailure(failure: UiFailure, error: unknown) {
  void invoke("record_ui_failure", { failure, reason: safeReason(error) }).catch(() => {});
}
