// Submits a contract to BscScan (testnet) as Solidity standard-json-input, with the exact compiler settings of the build.
//   node --env-file=.env scripts/verify-bscscan-json.mjs <address> <src/File.sol:Name> <constructor-args-hex> [standard-json-file]
// The standard JSON comes from `forge verify-contract ... --show-standard-json-input` when no file is given.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const [address, contract, argsHex, jsonFile] = process.argv.slice(2);
const key = process.env.ETHERSCAN_API_KEY;
if (!address || !contract || !key) throw new Error("usage: <address> <path:Name> <args-hex>; ETHERSCAN_API_KEY must be set");
const std =
  jsonFile && jsonFile !== "-"
    ? readFileSync(jsonFile, "utf8")
    : execFileSync("forge", ["verify-contract", address, contract, "--chain", "97", "--compiler-version", "0.8.24", "--evm-version", "cancun", "--num-of-optimizations", "200", "--show-standard-json-input"], { encoding: "utf8", maxBuffer: 1 << 26 });
const body = new URLSearchParams({
  module: "contract",
  action: "verifysourcecode",
  contractaddress: address,
  sourceCode: std,
  codeformat: "solidity-standard-json-input",
  contractname: contract,
  compilerversion: "v0.8.24+commit.e11b9ed9",
  constructorArguements: (argsHex ?? "").replace(/^0x/, ""),
});
const url = "https://api.etherscan.io/v2/api?chainid=97&apikey=" + key;
const r = await (await fetch(url, { method: "POST", body })).json();
console.log("submit:", r.status, r.message, r.status === "1" ? "guid " + r.result : String(r.result).slice(0, 300));
if (r.status !== "1") process.exit(1);
for (let i = 0; i < 20; i++) {
  await new Promise((s) => setTimeout(s, 15000));
  const c = await (await fetch(`https://api.etherscan.io/v2/api?chainid=97&module=contract&action=checkverifystatus&guid=${r.result}&apikey=${key}`)).json();
  console.log("status:", c.result);
  if (!/Pending/i.test(String(c.result))) process.exit(/Pass|Verified/i.test(String(c.result)) ? 0 : 2);
}
