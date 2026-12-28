/** What QuietTill really uses from BNB Chain. Shown on /docs and copied into the README by scripts/build-readme.mts. */
export interface BnbItem {
  what: string;
  use: string;
  links: { label: string; tx?: string; address?: string }[];
}

export const BNB_STACK: BnbItem[] = [
  {
    what: "BNB Smart Chain testnet (chain 97)",
    use: "Every contract, sale, advance, check and proof happens here. Fees are paid in test BNB.",
    links: [
      { label: "TillRegistry deployed", tx: "0x01a95fef2b5dac0d5a34ce936a7b33896675637334885e75b1f03fbc2bd0a0cf" },
      { label: "TillBooks deployed", tx: "0x0919d458b9947b1219386eaf3580010fda5f328802a99c6e1cf98ef346341918" },
      { label: "TillCredit deployed", tx: "0xc8c37c1f2a6283d42aa0d4e32c828a8a82858affd70c32037bb697f8c107bc9b" },
      { label: "TillEscrow deployed", tx: "0xf782c79e7b27c839280c570901ff2a6d2fb7e24e8d852dcc8589fabd750731d1" },
      { label: "TillRouter deployed", tx: "0x7dc8fc03f00c2f5cf6716353411e18a5a33bec35c8e8c7a29927ba89cd47f97d" },
      { label: "ProofDesk deployed", tx: "0xa48b8c77b6fd670e8ab04eee741106d8d8b5812c78d6362b2c5736ea0a88ecf7" },
    ],
  },
  {
    what: "BNB Chain RPC",
    use: "bsc-prebsc-dataseed.bnbchain.org serves the event history, and data-seed-prebsc-2-s1.bnbchain.org is the fallback for reads. Everyday reads use a third-party public endpoint (publicnode).",
    links: [],
  },
  {
    what: "ERC-8004 Identity Registry",
    use: "An optional on-chain identity for verifier and auditor agents, shown to a merchant next to a proof request. QuietTill uses the official testnet registry and deploys nothing of its own for it.",
    links: [
      { label: "Registry contract", address: "0x8004A818BFB912233c491871b3d84c89A494BD9e" },
      { label: "Demo verifier registered as agent #3331", tx: "0xa02f68cdb00936cefaf7877b2ebc5df682ad57da36a22f40fbd84b90ab8e49ad" },
    ],
  },
  {
    what: "Verified contracts",
    use: "The source of every QuietTill contract is verified on BscScan and Sourcify, so what runs can be read.",
    links: [
      { label: "TillRouter", address: "0x6087da749ef74dd32f3b46725b372d77f5a6bdee" },
      { label: "TillCredit", address: "0x854aa02e4c0b3eb1eb94fb1f2afa07b3f5914f04" },
      { label: "ProofDesk", address: "0x5ce9a756027150d793163ce1eb7bc0d7ce7c9527" },
    ],
  },
];
