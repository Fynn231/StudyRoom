export interface GateExit {
  status: number | null;
  signal: string | null;
  error?: string;
  evidenceErrors?: string[];
  reason?: string;
  processGroupVerifiedGone: boolean;
  cleanupVerified: boolean;
  exitCode: number;
}
export function runMusicGrantGate(
  evidence: string,
  fault?: "hang" | "signal-hang" | "exit" | "lost-run-response",
): Promise<GateExit>;
