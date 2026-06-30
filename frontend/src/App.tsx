import { useEffect, useMemo, useRef, useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { parseEther, formatEther } from "viem";
import { Flame, MagnifyingGlass, Scales, WarningCircle, CheckCircle, Lock, Eye, Coins, Broom, UserGear, Fingerprint } from "@phosphor-icons/react";
import { Waves } from "./Waves";
import {
  commitPlan, revealPlan, submitBurn, verify, settle, advanceEpoch, setAdmin, adminSweepProtocolPool,
  previewCommitHash, getPlan, getCounts, getPoolBalance, getConstants, listAll, listMine,
  PlanView, PlanRow, Counts, Constants, STATUS_LABEL,
} from "./contractService";

type Hex = `0x${string}`;
function shortAddr(a: string): string { return a && a.length > 12 ? `${a.slice(0, 6)}\u2026${a.slice(-4)}` : a || "-"; }
function shortHash(h: string): string { return h && h.length > 18 ? `${h.slice(0, 10)}\u2026${h.slice(-6)}` : h || "-"; }
function gen(w: string): string { try { const v = formatEther(BigInt(w || "0")); return v.length > 9 ? Number(v).toFixed(4) : v; } catch { return "0"; } }
function num(s: string): string { const n = Number(s || 0); return n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n); }
function vClass(v: string): "executed" | "partial" | "unverified" | "pend" { return v === "HONORED" ? "executed" : v === "PARTIAL" ? "partial" : (v === "PAPER_BURN" || v === "FRAUDULENT") ? "unverified" : "pend"; }

export function App() {
  const { address, isConnected } = useAccount();
  const acct = address as Hex | undefined;
  // commit form
  const [cToken, setCToken] = useState(""); const [cTarget, setCTarget] = useState(""); const [cDeadline, setCDeadline] = useState(""); const [cNotes, setCNotes] = useState(""); const [cNonce, setCNonce] = useState("");
  const [bond, setBond] = useState(""); const [preview, setPreview] = useState("");
  // reveal / burn forms
  const [rToken, setRToken] = useState(""); const [rTarget, setRTarget] = useState(""); const [rDeadline, setRDeadline] = useState(""); const [rNotes, setRNotes] = useState(""); const [rNonce, setRNonce] = useState("");
  const [bTx, setBTx] = useState(""); const [bUrls, setBUrls] = useState(""); const [bPre, setBPre] = useState(""); const [bPost, setBPost] = useState("");
  // admin forms
  const [sweepAmt, setSweepAmt] = useState(""); const [newAdmin, setNewAdmin] = useState("");
  const drafts = useRef<Record<number, { token: string; target: string; deadline: string; notes: string; nonce: string }>>({});
  const [rows, setRows] = useState<PlanRow[]>([]);
  const [mineOnly, setMineOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState<Counts>({ next: 0, revealed: 0, honored: 0, partial: 0, fraud: 0, epoch: 0, totalSlashed: "0" });
  const [pool, setPool] = useState("0");
  const [consts, setConsts] = useState<Constants | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [sel, setSel] = useState<PlanView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [netErr, setNetErr] = useState(false);
  const deskRef = useRef<HTMLDivElement>(null);

  async function refreshAll() {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const [c, p, list] = await Promise.all([
        getCounts(), getPoolBalance(),
        mineOnly && acct ? listMine(acct) : listAll(80),
      ]);
      setCounts(c); setPool(p); setRows(list);
      if (selId != null) { try { setSel(await getPlan(selId)); } catch { /* keep */ } }
      setNetErr(false);
    } catch { setNetErr(true); } finally { setLoading(false); }
  }
  useEffect(() => { refreshAll(); const t = setInterval(refreshAll, 12000); const onVis = () => { if (!document.hidden) refreshAll(); }; document.addEventListener("visibilitychange", onVis); return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mineOnly, acct]);
  useEffect(() => { getConstants().then(setConsts).catch(() => {}); }, []);

  function prefillReveal(id: number) { const d = drafts.current[id]; if (d) { setRToken(d.token); setRTarget(d.target); setRDeadline(d.deadline); setRNotes(d.notes); setRNonce(d.nonce); } else { setRToken(""); setRTarget(""); setRDeadline(""); setRNotes(""); setRNonce(""); } }
  async function pick(id: number) { setSelId(id); prefillReveal(id); setBTx(""); setBUrls(""); setBPre(""); setBPost(""); try { setSel(await getPlan(id)); } catch { setSel(null); } }
  function toDesk() { deskRef.current?.scrollIntoView({ behavior: "smooth" }); }
  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label); setNote("");
    try { return await fn(); } catch (e) { setNote(String((e as Error).message || e).slice(0, 220)); return undefined; }
    finally { setBusy(null); refreshAll(); }
  }

  // Preview the commit hash through the contract view (preview_commit_hash)
  async function onPreview() {
    if (cToken.trim().length < 2) return setNote("Token symbol required to preview the hash.");
    if (!(Number(cTarget) > 0)) return setNote("Target buyback amount must be > 0.");
    const dl = Math.floor(Number(cDeadline) || 0);
    if (cNonce.trim().length < 1) return setNote("A secret nonce is required to preview the hash.");
    const target = BigInt(Math.round(Number(cTarget)));
    const h = await run("Previewing commit hash", () => previewCommitHash(cToken, target, dl, cNonce));
    if (h) { setPreview(h); setNote("Commit hash previewed below. Commit when ready."); }
  }
  async function onCommit() {
    if (!acct) return;
    if (cToken.trim().length < 2) return setNote("Token symbol required.");
    if (!(Number(cTarget) > 0)) return setNote("Target buyback amount must be > 0.");
    const dl = Math.floor(Number(cDeadline) || 0);
    if (!(dl > counts.epoch)) return setNote(`Deadline epoch must be > current epoch (${counts.epoch}).`);
    if (cNonce.trim().length < 1) return setNote("A secret nonce is required.");
    if (!(Number(bond) >= 0.01)) return setNote("Bond >= 0.01 GEN.");
    const target = BigInt(Math.round(Number(cTarget)));
    // Always derive the hash from the contract's own preview to guarantee a match.
    const hash = await run("Previewing commit hash", () => previewCommitHash(cToken, target, dl, cNonce));
    if (!hash) return;
    setPreview(hash);
    const id = await run("Committing the plan hash", () => commitPlan(acct!, hash, parseEther(bond.trim())));
    if (id != null) {
      drafts.current[id] = { token: cToken.trim(), target: target.toString(), deadline: String(dl), notes: cNotes.trim(), nonce: cNonce.trim() };
      setSelId(id); prefillReveal(id); setNote(`Plan #${id} committed. Reveal it to lock the terms.`);
      setCToken(""); setCTarget(""); setCDeadline(""); setCNotes(""); setCNonce(""); setBond(""); setPreview("");
    }
  }
  async function onReveal() { if (!acct || selId == null) return; if (!(Number(rTarget) > 0) || !(Number(rDeadline) > 0) || rNonce.trim().length < 1) return setNote("Reveal the EXACT token, target, deadline & nonce you committed."); await run("Revealing the plan", () => revealPlan(acct!, selId!, rToken, BigInt(Math.round(Number(rTarget))), Math.floor(Number(rDeadline)), rNotes, rNonce)); }
  async function onBurn() { if (!acct || selId == null) return; if (bTx.trim().length < 8) return setNote("At least one burn tx hash."); if (!/https?:\/\//.test(bUrls)) return setNote("At least one explorer URL (https)."); if (!(Number(bPre) > 0) || !(Number(bPost) >= 0)) return setNote("Pre/post supply required."); await run("Submitting the burn proof", () => submitBurn(acct!, selId!, bTx, bUrls, BigInt(Math.round(Number(bPre))), BigInt(Math.round(Number(bPost))))); setBTx(""); setBUrls(""); setBPre(""); setBPost(""); }
  async function onVerify() { if (acct && selId != null) await run("Verifying across explorers", () => verify(acct!, selId!)); }
  async function onSettle() { if (acct && selId != null) await run("Settling (slash / refund)", () => settle(acct!, selId!)); }
  async function onAdvance() { if (acct) await run("Advancing the epoch", () => advanceEpoch(acct!)); }
  async function onSweep() { if (!acct) return; if (!(Number(sweepAmt) > 0)) return setNote("Sweep amount (wei) must be > 0."); await run("Sweeping the protocol pool", () => adminSweepProtocolPool(acct!, BigInt(Math.round(Number(sweepAmt))))); setSweepAmt(""); }
  async function onSetAdmin() { if (!acct) return; if (!/^0x[0-9a-fA-F]{40}$/.test(newAdmin.trim())) return setNote("New admin must be a 0x… address."); await run("Setting a new admin", () => setAdmin(acct!, newAdmin.trim())); setNewAdmin(""); }

  const claimedDelta = useMemo(() => {
    const pre = Number(bPre) || 0; const post = Number(bPost) || 0;
    return pre >= post ? pre - post : 0;
  }, [bPre, bPost]);
  const honoredRate = useMemo(() => { const tot = counts.honored + counts.partial + counts.fraud; return tot > 0 ? Math.round((counts.honored / tot) * 100) : 0; }, [counts]);

  return (
    <>
      <div className="wavesbg"><Waves backgroundColor="#f3f4ed" strokeColor="rgba(8,113,231,0.20)" /></div>
      <div className="bp">
      <section className="hero">
        <nav className="pillnav">
          <span className="logo">Burnproof.</span>
          <div className="links"><a onClick={toDesk}>Plans</a><a onClick={toDesk}>Method</a><a onClick={toDesk}>Pool</a></div>
          <ConnectButton showBalance={false} chainStatus="none" accountStatus="address" />
        </nav>
        <div className="hero-mid">
          <span className="eyebrow anim-up">Commit-reveal buyback &amp; burn verification</span>
          <h1 className="serif anim-scale">Burned, not<br /><span className="it">announced.</span></h1>
          <p className="hsub anim-up2">A company commits the hash of its buyback plan, reveals it later, then proves the burn.</p>
          <p className="hlead anim-up2">A panel corroborates the burn across multiple explorers and cross-checks the supply delta. Paper burns and partial burns are slashed.</p>
        </div>
      </section>

      <main className="desk" ref={deskRef}>
        {netErr && <div className="strip"><WarningCircle size={14} weight="bold" /> Lost the studionet read. Showing the last call; retrying every 12s.</div>}
        <div className="stats">
          <div><b>{counts.next}</b><span>plans</span></div>
          <div><b>{counts.revealed}</b><span>revealed</span></div>
          <div><b>{counts.honored}</b><span>honored</span></div>
          <div><b>{counts.partial}</b><span>partial</span></div>
          <div><b>{counts.fraud}</b><span>fraud</span></div>
          <div><b>{counts.epoch}</b><span>epoch</span></div>
          <div><b>{gen(counts.totalSlashed)}</b><span>GEN slashed</span></div>
          <div><b>{honoredRate}%</b><span>honored rate</span></div>
        </div>
        <div className="cols">
          <section className="main">
            <div className="mh">
              <h2 className="serif">Buyback plans</h2>
              <div className="mh-right">
                <span className="mono mut">commit &middot; reveal &middot; burn &middot; verify &middot; settle</span>
                <button className={`tog ${mineOnly ? "on" : ""}`} onClick={() => setMineOnly(v => !v)} disabled={!isConnected} title="Filter to plans from your address (list_plans_of)">{mineOnly ? "My plans" : "All plans"}</button>
              </div>
            </div>
            {loading ? <div className="skel">{[0, 1, 2].map(i => <div key={i} className="sk" />)}</div>
            : rows.length === 0 ? <p className="empty">{mineOnly ? "No plans from your address yet." : "No plans yet. Commit the first one on the right."}</p>
            : <div className="rows">{rows.map(r => (
                <button key={r.id} className={`rep ${selId === r.id ? "on" : ""}`} onClick={() => pick(r.id)}>
                  <span className="rid">#{r.id}</span>
                  <span className="rtok mono">{r.tokenSymbol || "committed"}</span>
                  <span className="rbar"><i style={{ width: `${Math.min(100, r.supplyMatchPct)}%` }} className={vClass(r.verdict)} /></span>
                  <span className="rpct mono">{r.status >= 3 ? r.supplyMatchPct + "%" : STATUS_LABEL[r.status]}</span>
                  <span className={`call ${vClass(r.verdict)}`}>{r.verdict || STATUS_LABEL[r.status]}</span>
                </button>
              ))}</div>}

            {sel && selId != null && (
              <div className="detail">
                <div className="dh"><h3 className="mono">{sel.tokenSymbol || `plan #${selId}`} <span className="mut">#{selId}</span></h3><span className={`call ${vClass(sel.verdict)}`}>{sel.verdict || STATUS_LABEL[sel.status]}</span></div>
                <div className="kv"><span>status</span><b className="mono">{STATUS_LABEL[sel.status]} ({sel.status})</b></div>
                <div className="kv"><span>company</span><b className="mono">{shortAddr(sel.company)}</b></div>
                <div className="kv"><span>committed hash</span><b className="mono" title={sel.committedHash}>{shortHash(sel.committedHash)}</b></div>
                <div className="kv"><span>committed epoch</span><b className="mono">{sel.committedEpoch}</b></div>
                <div className="kv"><span>bond</span><b className="mono">{gen(sel.bondWei)} GEN</b></div>
                {sel.status >= 1 && <>
                  <div className="kv"><span>target buyback</span><b className="mono">{num(sel.targetAmount)} {sel.tokenSymbol}</b></div>
                  <div className="kv"><span>deadline epoch</span><b className="mono">{sel.deadlineEpoch}</b></div>
                  <div className="kv"><span>revealed epoch</span><b className="mono">{sel.revealedEpoch}</b></div>
                  {sel.planNotes && <div className="kv"><span>plan notes</span><span className="mono" style={{ textAlign: "right", maxWidth: 240 }}>{sel.planNotes}</span></div>}
                </>}
                {sel.status >= 2 && <>
                  <div className="kv"><span>supply</span><b className="mono">{num(sel.preBurnSupply)} &rarr; {num(sel.postBurnSupply)}</b></div>
                  <div className="kv"><span>claimed delta</span><b className="mono">{num(String(Math.max(0, Number(sel.preBurnSupply) - Number(sel.postBurnSupply))))}</b></div>
                  <div className="kv"><span>burn submitted epoch</span><b className="mono">{sel.burnSubmittedEpoch}</b></div>
                  <div className="kv"><span>burn txs / explorers</span><b className="mono">{sel.burnTxHashes.length} / {sel.explorerUrls.length}</b></div>
                  {sel.burnTxHashes.length > 0 && <div className="kv col"><span>burn tx hashes</span><div className="hashlist">{sel.burnTxHashes.map((t, i) => <code key={i} className="mono" title={t}>{shortHash(t)}</code>)}</div></div>}
                  {sel.explorerUrls.length > 0 && <div className="kv col"><span>explorer urls</span><div className="hashlist">{sel.explorerUrls.map((u, i) => <a key={i} className="src-a mono" href={u} target="_blank" rel="noreferrer">{u.replace(/^https?:\/\//, "").slice(0, 42)}</a>)}</div></div>}
                </>}
                {sel.status >= 3 && <>
                  <div className="kv"><span>burn confirmed</span><b className="mono">{sel.burnConfirmed ? "yes" : "no"}</b></div>
                  <div className="kv"><span>supply match</span><b className="mono">{sel.supplyMatchPct}%</b></div>
                  <div className="kv"><span>corroborating sources</span><b className="mono">{sel.sourcesCorroborating}</b></div>
                  <div className="kv"><span>verdict</span><b className="mono">{sel.verdict || "-"}</b></div>
                  <div className="kv"><span>verified epoch</span><b className="mono">{sel.verifiedEpoch}</b></div>
                </>}
                {sel.status >= 4 && <>
                  <div className="kv"><span>slashed</span><b className="mono">{gen(sel.slashedWei)} GEN</b></div>
                  <div className="kv"><span>refunded</span><b className="mono">{gen(sel.refundedWei)} GEN</b></div>
                </>}
                {sel.rationale && <p className="why">{sel.rationale}</p>}
                <div className="acts">
                  {sel.status === 0 && (
                    <div className="revealform">
                      <label>Reveal the committed plan (exact values + nonce)</label>
                      <input value={rToken} onChange={e => setRToken(e.target.value)} placeholder="token symbol" />
                      <div className="row2"><input value={rTarget} onChange={e => setRTarget(e.target.value)} placeholder="target amount" inputMode="numeric" /><input value={rDeadline} onChange={e => setRDeadline(e.target.value)} placeholder="deadline epoch" inputMode="numeric" /></div>
                      <input value={rNotes} onChange={e => setRNotes(e.target.value)} placeholder="plan notes (optional)" />
                      <input value={rNonce} onChange={e => setRNonce(e.target.value)} placeholder="secret nonce" />
                      <button className="cta sm" disabled={!isConnected || !!busy} onClick={onReveal}><Eye size={15} weight="bold" /> Reveal plan</button>
                    </div>
                  )}
                  {sel.status === 1 && (
                    <div className="revealform">
                      <label>Submit burn proof (multi-explorer)</label>
                      <input value={bTx} onChange={e => setBTx(e.target.value)} placeholder="burn tx hashes, comma-separated" />
                      <input value={bUrls} onChange={e => setBUrls(e.target.value)} placeholder="explorer URLs, comma-separated (1-4)" />
                      <div className="row2"><input value={bPre} onChange={e => setBPre(e.target.value)} placeholder="pre-burn supply" inputMode="numeric" /><input value={bPost} onChange={e => setBPost(e.target.value)} placeholder="post-burn supply" inputMode="numeric" /></div>
                      <p className="hint">claimed supply delta: {num(String(claimedDelta))}</p>
                      <button className="cta sm" disabled={!isConnected || !!busy} onClick={onBurn}><Flame size={15} weight="bold" /> Submit burn</button>
                    </div>
                  )}
                  {sel.status === 2 && <button className="cta sm" disabled={!isConnected || !!busy} onClick={onVerify}><MagnifyingGlass size={15} weight="bold" /> Verify across explorers</button>}
                  {sel.status === 3 && <button className="cta sm" disabled={!isConnected || !!busy} onClick={onSettle}><Scales size={15} weight="bold" /> Settle (slash / refund)</button>}
                  {sel.status >= 4 && <p className="done"><CheckCircle size={15} weight="fill" /> {sel.verdict?.toLowerCase()} &middot; settled.</p>}
                </div>
              </div>
            )}
          </section>

          <aside className="side">
            <div className="card">
              <h3 className="serif">Commit a buyback plan</h3>
              <p className="ph">Commit the hash now; reveal the terms later. The hash binds token, target, deadline &amp; a secret nonce.</p>
              <label>Token symbol</label>
              <input value={cToken} onChange={e => { setCToken(e.target.value); setPreview(""); }} placeholder="e.g. ACME" />
              <label>Target buyback amount</label>
              <input value={cTarget} onChange={e => { setCTarget(e.target.value); setPreview(""); }} placeholder="e.g. 500000" inputMode="numeric" />
              <label>Deadline epoch (&gt; {counts.epoch})</label>
              <input value={cDeadline} onChange={e => { setCDeadline(e.target.value); setPreview(""); }} placeholder={`e.g. ${counts.epoch + 5}`} inputMode="numeric" />
              <label>Plan notes (optional)</label>
              <input value={cNotes} onChange={e => setCNotes(e.target.value)} placeholder="context for the panel" />
              <label>Secret nonce</label>
              <input value={cNonce} onChange={e => { setCNonce(e.target.value); setPreview(""); }} placeholder="keep this to reveal later" />
              <label>Bond (GEN, &ge; 0.01)</label>
              <input value={bond} onChange={e => setBond(e.target.value)} placeholder="e.g. 0.05" inputMode="decimal" />
              <button className="ghost full" disabled={!!busy} onClick={onPreview}><Fingerprint size={15} weight="bold" /> Preview commit hash</button>
              {preview && <p className="hashbox mono" title={preview}>sha256: {shortHash(preview)}</p>}
              <button className="cta full" disabled={!isConnected || !!busy} onClick={onCommit}><Lock size={15} weight="bold" /> {isConnected ? "Commit the plan" : "Connect a wallet"}</button>
            </div>

            <div className="card">
              <h3 className="serif">Protocol pool</h3>
              <p className="ph">Slashed bonds accrue to the protocol pool: <b>{gen(pool)} GEN</b>. Current epoch {counts.epoch}.</p>
              <button className="ghost full" disabled={!isConnected || !!busy} onClick={onAdvance}><Coins size={15} weight="bold" /> {isConnected ? "Advance epoch (admin)" : "Connect a wallet"}</button>
              <label>Sweep amount (wei)</label>
              <input value={sweepAmt} onChange={e => setSweepAmt(e.target.value)} placeholder="e.g. 5000000000000000" inputMode="numeric" />
              <button className="ghost full" disabled={!isConnected || !!busy} onClick={onSweep}><Broom size={15} weight="bold" /> Sweep protocol pool (admin)</button>
              <label>New admin address</label>
              <input value={newAdmin} onChange={e => setNewAdmin(e.target.value)} placeholder="0x…" />
              <button className="ghost full" disabled={!isConnected || !!busy} onClick={onSetAdmin}><UserGear size={15} weight="bold" /> Set admin (admin)</button>
            </div>

            {consts && (
              <div className="card">
                <h3 className="serif">Protocol constants</h3>
                <div className="kv"><span>min bond</span><b className="mono">{gen(consts.minBondWei)} GEN</b></div>
                <div className="kv"><span>honored floor</span><b className="mono">{consts.honoredFloorPct}%</b></div>
                <div className="kv"><span>partial floor</span><b className="mono">{consts.partialFloorPct}%</b></div>
                <div className="kv"><span>min sources (honored)</span><b className="mono">{consts.minSourcesForHonored}</b></div>
                <div className="kv"><span>max explorer urls</span><b className="mono">{consts.maxExplorerUrls}</b></div>
                <div className="kv"><span>supply match tol</span><b className="mono">{consts.supplyMatchTol}</b></div>
                <div className="kv"><span>paper-burn slash</span><b className="mono">{(consts.paperBurnSlashBps / 100).toFixed(0)}%</b></div>
                <div className="kv"><span>partial-burn slash</span><b className="mono">{(consts.partialBurnSlashBps / 100).toFixed(0)}%</b></div>
              </div>
            )}
          </aside>
        </div>
      </main>

      {(busy || note) && <div className="toast">{busy ? `${busy}\u2026` : note}</div>}
      </div>
    </>
  );
}
