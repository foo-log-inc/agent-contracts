import { checkInput as check } from "ssot-contracts/render/compiled";
import type { RenderError } from "ssot-contracts/render";

// 生成済み検査の keyword と severity を旧 API の issues にも残す。
export function checkInput(violations: { path: string; reason: string; keyword: string; severity: string }[]) {
  try { check(violations); }
  catch (error) {
    const { issues } = error as RenderError;
    for (const [i, { keyword, severity }] of violations.entries()) Object.assign(issues[i], { keyword, severity });
    throw error;
  }
}
