import { createClient, createAccount } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";
import { CONTRACT_ADDRESS } from "./chain";

type Hex = `0x${string}`;
const TIMEOUT_MS = 300_000;

export type Verdict = "HONORED" | "PARTIAL" | "PAPER_BURN" | "FRAUDULENT" | "";
// status: 0 COMMITTED, 1 REVEALED, 2 BURN_SUBMITTED, 3 VERIFIED, 4 SETTLED
export const STATUS_LABEL = ["committed", "revealed", "burn submitted", "verified", "settled"];
export const MIN_BOND_WEI = 10_000_000_000_000_000n; // 0.01 GEN

// ─── Defensive pick: tolerate dict-shaped OR positional array-shaped returns ──
export function pick<T = any>(obj: any, key: string, idx: number, dflt: T): T {
  if (obj == null) return dflt;
  if (typeof obj === "object" && !Array.isArray(obj)) {
    if (key in obj && obj[key] != null) return obj[key] as T;
    return dflt;
  }
  if (Array.isArray(obj)) {
    if (idx >= 0 && idx < obj.length && obj[idx] != null) return obj[idx] as T;
    return dflt;
  }
  return dflt;
}

// ─── Types ────────────────────────────────────────────────────────────────
export interface PlanView {
  planId: number;
  company: string;
  committedHash: string;
  committedEpoch: number;
  bondWei: string;
  tokenSymbol: string;
  targetAmount: string;
  deadlineEpoch: number;
  planNotes: string;
  revealedEpoch: number;
  burnTxHashes: string[];
  explorerUrls: string[];
  preBurnSupply: string;
  postBurnSupply: string;
  burnSubmittedEpoch: number;
  status: number;
  verdict: Verdict;
  burnConfirmed: boolean;
  supplyMatchPct: number;
  sourcesCorroborating: number;
  rationale: string;
  verifiedEpoch: number;
  slashedWei: string;
  refundedWei: string;
}
export interface PlanRow extends PlanView { id: number; }

export interface Counts {
  next: number; revealed: number; honored: number; partial: number;
  fraud: number; epoch: number; totalSlashed: string;
}

export interface Constants {
  minBondWei: string;
  supplyMatchTol: number;
  minSourcesForHonored: number;
  maxExplorerUrls: number;
  honoredFloorPct: number;
  partialFloorPct: number;
  paperBurnSlashBps: number;
  partialBurnSlashBps: number;
}

// ─── Clients ──────────────────────────────────────────────────────────────
function readClient() { return createClient({ chain: studionet, account: createAccount() }); }
function writeClient(account: Hex) { return createClient({ chain: studionet, account }); }

async function waitAccepted(client: any, hash: Hex) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Transaction timed out")), TIMEOUT_MS);
  });
  try {
    await Promise.race([
      client.waitForTransactionReceipt({ hash: hash as never, status: TransactionStatus.ACCEPTED, interval: 5000, retries: 80 }),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function send(account: Hex, fn: string, args: any[], value: bigint = 0n): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({ address: CONTRACT_ADDRESS as Hex, functionName: fn, args, value })) as Hex;
  await waitAccepted(wc, h);
}

async function read(fn: string, args: any[] = []): Promise<any> {
  return readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: fn, args });
}

// ─── Local sha256 mirror of the contract payload (for offline preview) ──────
export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ════════════════════════════ WRITES ═══════════════════════════════════════

// PAYABLE — bond value (wei) must be >= MIN_BOND_WEI (0.01 GEN)
export async function commitPlan(account: Hex, committedHash: string, bondWei: bigint): Promise<number> {
  if (bondWei < MIN_BOND_WEI) throw new Error("Bond below minimum (0.01 GEN)");
  await send(account, "commit_plan", [committedHash], bondWei);
  const c = await getCounts();
  return c.next - 1;
}

export async function revealPlan(
  account: Hex, planId: number, tokenSymbol: string, targetAmount: bigint,
  deadlineEpoch: number, planNotes: string, nonce: string,
): Promise<void> {
  await send(account, "reveal_plan", [planId, tokenSymbol.trim(), targetAmount, deadlineEpoch, planNotes.trim(), nonce.trim()]);
}

export async function submitBurn(
  account: Hex, planId: number, txHashesCsv: string, explorerUrlsCsv: string,
  preBurnSupply: bigint, postBurnSupply: bigint,
): Promise<void> {
  await send(account, "submit_burn", [planId, txHashesCsv.trim(), explorerUrlsCsv.trim(), preBurnSupply, postBurnSupply]);
}

export async function verify(account: Hex, planId: number): Promise<void> {
  await send(account, "verify", [planId]);
}

export async function settle(account: Hex, planId: number): Promise<void> {
  await send(account, "settle", [planId]);
}

export async function advanceEpoch(account: Hex): Promise<void> {
  await send(account, "advance_epoch", []);
}

export async function setAdmin(account: Hex, newAdmin: string): Promise<void> {
  await send(account, "set_admin", [newAdmin.trim()]);
}

export async function adminSweepProtocolPool(account: Hex, amountWei: bigint): Promise<void> {
  await send(account, "admin_sweep_protocol_pool", [amountWei]);
}

// ════════════════════════════ VIEWS ════════════════════════════════════════

function mapPlan(r: any): PlanView {
  const txs = pick<any[]>(r, "burn_tx_hashes", 10, []);
  const urls = pick<any[]>(r, "explorer_urls", 11, []);
  return {
    planId: Number(pick(r, "plan_id", 0, 0)),
    company: String(pick(r, "company", 1, "")),
    committedHash: String(pick(r, "committed_hash", 2, "")),
    committedEpoch: Number(pick(r, "committed_epoch", 3, 0)),
    bondWei: String(pick(r, "bond_wei", 4, "0")),
    tokenSymbol: String(pick(r, "token_symbol", 5, "")),
    targetAmount: String(pick(r, "target_amount", 6, "0")),
    deadlineEpoch: Number(pick(r, "deadline_epoch", 7, 0)),
    planNotes: String(pick(r, "plan_notes", 8, "")),
    revealedEpoch: Number(pick(r, "revealed_epoch", 9, 0)),
    burnTxHashes: Array.isArray(txs) ? txs.map(String) : [],
    explorerUrls: Array.isArray(urls) ? urls.map(String) : [],
    preBurnSupply: String(pick(r, "pre_burn_supply", 12, "0")),
    postBurnSupply: String(pick(r, "post_burn_supply", 13, "0")),
    burnSubmittedEpoch: Number(pick(r, "burn_submitted_epoch", 14, 0)),
    status: Number(pick(r, "status", 15, 0)),
    verdict: String(pick(r, "verdict", 16, "")) as Verdict,
    burnConfirmed: Boolean(pick(r, "burn_confirmed", 17, false)),
    supplyMatchPct: Number(pick(r, "supply_match_pct", 18, 0)),
    sourcesCorroborating: Number(pick(r, "sources_corroborating", 19, 0)),
    rationale: String(pick(r, "rationale", 20, "")),
    verifiedEpoch: Number(pick(r, "verified_epoch", 21, 0)),
    slashedWei: String(pick(r, "slashed_wei", 22, "0")),
    refundedWei: String(pick(r, "refunded_wei", 23, "0")),
  };
}

export async function getPlan(id: number): Promise<PlanView> {
  return mapPlan(await read("get_plan", [id]));
}

export async function getCounts(): Promise<Counts> {
  const r = await read("get_counts", []);
  const p = String(r).split("||");
  return {
    next: Number(p[0] || 0), revealed: Number(p[1] || 0), honored: Number(p[2] || 0),
    partial: Number(p[3] || 0), fraud: Number(p[4] || 0), epoch: Number(p[5] || 0),
    totalSlashed: String(p[6] || "0"),
  };
}

export async function getPoolBalance(): Promise<string> {
  const r = await read("get_pool_balance", []);
  return String(r ?? "0");
}

export async function listPlans(): Promise<number[]> {
  const r = await read("list_plans", []);
  return Array.isArray(r) ? r.map((x) => Number(x)) : [];
}

export async function listPlansOf(companyHex: string): Promise<number[]> {
  const r = await read("list_plans_of", [companyHex]);
  return Array.isArray(r) ? r.map((x) => Number(x)) : [];
}

// Read-only contract preview of the commit hash (sha256 of SYM|target|deadline|nonce)
export async function previewCommitHash(
  tokenSymbol: string, targetAmount: bigint, deadlineEpoch: number, nonce: string,
): Promise<string> {
  const r = await read("preview_commit_hash", [tokenSymbol.trim(), targetAmount, deadlineEpoch, nonce.trim()]);
  return String(r ?? "");
}

export async function getConstants(): Promise<Constants> {
  const r = await read("get_constants", []);
  return {
    minBondWei: String(pick(r, "MIN_BOND_WEI", 0, "0")),
    supplyMatchTol: Number(pick(r, "SUPPLY_MATCH_TOL", 1, 0)),
    minSourcesForHonored: Number(pick(r, "MIN_SOURCES_FOR_HONORED", 2, 0)),
    maxExplorerUrls: Number(pick(r, "MAX_EXPLORER_URLS", 3, 0)),
    honoredFloorPct: Number(pick(r, "HONORED_FLOOR_PCT", 4, 0)),
    partialFloorPct: Number(pick(r, "PARTIAL_FLOOR_PCT", 5, 0)),
    paperBurnSlashBps: Number(pick(r, "PAPER_BURN_SLASH_BPS", 6, 0)),
    partialBurnSlashBps: Number(pick(r, "PARTIAL_BURN_SLASH_BPS", 7, 0)),
  };
}

// ─── Aggregate loaders ──────────────────────────────────────────────────────
export async function listAll(maxRows = 80): Promise<PlanRow[]> {
  let ids = await listPlans();
  if (ids.length === 0) return [];
  ids = ids.slice(-maxRows).reverse();
  const rows = await Promise.all(ids.map(async (id) => {
    try { const p = await getPlan(id); return { id, ...p }; } catch { return null; }
  }));
  return rows.filter((r): r is PlanRow => r !== null);
}

export async function listMine(companyHex: string, maxRows = 80): Promise<PlanRow[]> {
  let ids = await listPlansOf(companyHex);
  if (ids.length === 0) return [];
  ids = ids.slice(-maxRows).reverse();
  const rows = await Promise.all(ids.map(async (id) => {
    try { const p = await getPlan(id); return { id, ...p }; } catch { return null; }
  }));
  return rows.filter((r): r is PlanRow => r !== null);
}
