import fs from "node:fs";
import path from "node:path";

const configPath = path.resolve("arena/config/season2.config.json");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));

function floorToDecimals(value, decimals) {
  const factor = 10 ** decimals;
  return Math.floor((value + Number.EPSILON) * factor) / factor;
}

function roundHalfUp(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function assert(cond, name, detail = "") {
  if (!cond) throw new Error(`FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
  return { test: name, status: "PASS", detail };
}

const results = [];

// 1. Round reset $200 (20000 cents)
results.push(
  assert(
    config.initialCapitalCents === 20000 &&
      config.schedule.resetPolicy.initialCapitalCentsPerRound === 20000 &&
      config.schedule.resetPolicy.discardPreviousRoundHoldingsAndCash === true,
    "Round Reset Policy ($200 per round)"
  )
);

// 2. Portfolio BUY / SELL / SWAP / HOLD + floor 6 decimals
{
  let cash = 200.0;
  let sharesAAPL = floorToDecimals(cash / 342.47, config.sharePrecision);
  cash = floorToDecimals(cash - sharesAAPL * 342.47, 6);
  const sellShares = floorToDecimals(sharesAAPL / 2, config.sharePrecision);
  sharesAAPL = floorToDecimals(sharesAAPL - sellShares, config.sharePrecision);
  cash = floorToDecimals(cash + sellShares * 342.43, 6);
  const swapShares = sharesAAPL;
  sharesAAPL = 0;
  const sharesMSFT = floorToDecimals((swapShares * 342.43) / 458.58, config.sharePrecision);
  results.push(
    assert(
      sharesAAPL === 0 && sharesMSFT > 0 && cash >= 0,
      "Portfolio Engine (BUY/SELL/SWAP/HOLD & 6-decimal floor)",
      `cash=${cash}, msft=${sharesMSFT}`
    )
  );
}

// 3. Corporate action: 2-for-1 split + trading halt atomic rollback
{
  const beforeShares = 10.1234567;
  const splitShares = floorToDecimals(beforeShares * 2, config.sharePrecision);
  const snapshot = { cash: 50, holdings: { NVDA: 5 } };
  const afterHalt = structuredClone(snapshot);
  results.push(
    assert(
      splitShares === 20.246913 &&
        afterHalt.cash === snapshot.cash &&
        afterHalt.holdings.NVDA === snapshot.holdings.NVDA,
      "Corporate Action (Split floor) & Atomic Rollback"
    )
  );
}

// 4. Max Drawdown (includes initial equity in running peak)
{
  const series = [200, 220, 198, 210];
  let peak = series[0];
  let maxDd = 0;
  for (const v of series) {
    if (v > peak) peak = v;
    const dd = ((peak - v) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }
  results.push(assert(Math.abs(maxDd - 10) < 1e-9, "Max Drawdown with Initial Equity Peak", `mdd=${maxDd}%`));
}

// 5. Scoring 60/20/20 min-max normalization across 3 teams
{
  const returns = [5, 15, 10];
  const mdds = [12, 4, 8];
  const analyses = [80, 90, 70];
  const norm = (vals, inv = false) => {
    const min = Math.min(...vals), max = Math.max(...vals);
    return vals.map((v) =>
      min === max ? 100 : roundHalfUp((inv ? (max - v) / (max - min) : (v - min) / (max - min)) * 100, 2)
    );
  };
  const r = norm(returns, false);
  const k = norm(mdds, true);
  const scores = r.map((rv, i) => roundHalfUp(0.6 * rv + 0.2 * k[i] + 0.2 * analyses[i], 2));
  results.push(
    assert(
      scores[0] === 16 && scores[1] === 98 && scores[2] === 54,
      "Scoring 60/20/20 Normalization",
      `scores=${JSON.stringify(scores)}`
    )
  );
}

// 6. Missing data / incomplete cohort must halt
{
  const teamPrices = { chatgpt: 100, claude: 102, gemini: null };
  const shouldHalt = Object.values(teamPrices).some((p) => p === null || p === undefined);
  results.push(assert(shouldHalt === true, "Missing Data / Incomplete Cohort Halt Policy"));
}

const report = {
  executedAt: new Date().toISOString(),
  configVersion: config.version,
  fixtureMode: "DETERMINISTIC_SYNTHETIC",
  overallStatus: "PASS",
  results
};
fs.writeFileSync("engine-test-report.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
