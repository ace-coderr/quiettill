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
      { label: "TillBooks deployed", tx: "0x6cddd78ddd2c79aa1b2ba9d7266d3d3e2ce713779d628c331d82957b1be66e3c" },
      { label: "TillCredit deployed", tx: "0x9db0aaca54438e2853968536e2f393003ee15e80b46a0b2ac3b7d5a30499d876" },
      { label: "TillEscrow deployed", tx: "0x89fa4e37cdba362aaa423b6127f6a5b0924e953d87414c7d0011fc5d793cf50f" },
      { label: "TillRouter deployed", tx: "0x6e9868f1e32ae758aeb06f1c2be162782c614a38d61b52c03effb3c45a7b53b7" },
      { label: "ProofDesk deployed", tx: "0x4e9570544faf97c5099b3b50533ab98e87fb39b97941eb195536e43f39e713dc" },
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
      { label: "TillRouter", address: "0x73d6fd90045ed39986fea18252b842ac3c584b65" },
      { label: "TillCredit", address: "0xfd85a0ed11c31545aeedb051a034bcc5a8dd590e" },
      { label: "ProofDesk", address: "0xb49b336c1d33852ed179da9c1eed66a21c9cd96c" },
    ],
  },
];
