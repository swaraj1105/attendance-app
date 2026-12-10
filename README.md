# BlockAttend

A student attendance dashboard that records attendance on the Ethereum Sepolia test network. Teachers connect MetaMask, mark students Present, Late or Absent (manually or by scanning a student QR code), and review the results on a dashboard that can be exported as CSV.

## Features

- **Dashboard:** student, class and block counts, "Present Today", a recent-activity table and a weekly trend chart.
- **Mark attendance:** pick a class, a student, a date and a status (Present, Late or Absent). Present and Late are sent to the smart contract as a Sepolia transaction.
- **QR scanner:** scan a student's QR code with the camera to mark them present for today.
- **Student ID generator:** create a QR code for any student, containing their name and wallet address.
- **Students and classes:** add and remove students (name and wallet address) and classes (name and teacher).
- **CSV export:** download all recorded attendance, including the transaction hash for on-chain records.
- **Setup guide:** a five-step checklist on the dashboard (connect wallet, switch to Sepolia, set up the contract, add students, mark the first attendance) with a button for the next step. It hides itself when finished, and can be hidden or shown again from Settings.
- **Responsive layout** with a slide-out menu on phones.
- **Factory reset** in Settings, which clears all local data.

## How it works

- Marking a student **Present** or **Late** calls `markAttendance(address)` on the attendance contract through MetaMask. The app waits for the transaction to be mined and stores the transaction hash.
- Marking a student **Absent** is saved locally only. No transaction is sent.
- Students, classes and the attendance list shown in the app are stored in the browser's `localStorage`. Clearing site data, or using another browser or device, starts fresh.

## Tech stack

- [Next.js](https://nextjs.org) 16 (App Router), React 19, TypeScript
- Tailwind CSS 4
- [ethers](https://docs.ethers.org/v6/) 6 for the wallet and contract calls
- [html5-qrcode](https://github.com/mebjas/html5-qrcode) and [qrcode.react](https://github.com/zpao/qrcode.react) for scanning and generating QR codes
- [Recharts](https://recharts.org) for the weekly trend chart
- [lucide-react](https://lucide.dev) for icons

## Getting started

### Requirements

- Node.js 20.9 or newer
- The [MetaMask](https://metamask.io) browser extension, set to the **Sepolia** test network, with some Sepolia test ETH for gas

### Run locally

```bash
git clone https://github.com/swaraj1105/attendance-app.git
cd attendance-app
npm install
npm run dev
```

Open http://localhost:3000.

Other scripts: `npm run build`, `npm run start` and `npm run lint`.

### Contract

Attendance is recorded on a small smart contract on Sepolia ([`contracts/BlockAttend.sol`](contracts/BlockAttend.sol)). Only the wallet that deployed it, the **teacher**, can mark attendance. You can manage this entirely from the dashboard:

- **Create your own contract:** open **Settings**, connect your wallet on Sepolia and press **Create my attendance contract**. Confirm the transaction in MetaMask. Your wallet becomes the teacher and the app starts using the new contract. No Remix or other tools needed.
- **Use an existing contract:** paste its address under **Settings → Use a different contract**. The app checks that it is an attendance contract.
- **Go back to the default** with the link under the address field.

The choice is saved in the browser. A bar at the top of the page tells you if you need to connect, switch to Sepolia, or if your wallet is not the teacher.

To change the default contract for everyone who opens the site, copy `.env.example` to `.env.local` and set:

```
NEXT_PUBLIC_CONTRACT_ADDRESS=0xYourContractAddress
```

Restart `npm run dev` after changing it. On Vercel, add the same variable under Project Settings → Environment Variables and redeploy, because the value is baked in at build time.

The functions the app calls are defined near the top of `app/page.tsx`:

```ts
const ABI = [
  "function markAttendance(address _student) external",
  "function getAttendanceCount(address _student) external view returns (uint256)"
];
```

## Usage

1. Open the app and click **Connect Wallet** at the bottom of the sidebar.
2. Add your classes under **Classes** and your students under **Students**. Each student needs a wallet address.
3. To mark attendance by hand, open **Mark Attendance**, choose the class, student, date and status, and submit. Confirm the transaction in MetaMask.
4. To use QR codes, open **QR Scanner**, pick a student under "Student ID Generator" and show the code. On the teacher's device, press **Start Camera** and scan it.
5. Watch the **Dashboard** for new records, and use **Download CSV** on the Recent Activity card to export them.

## Project structure

```
app/
├── page.tsx        # the whole dashboard: tabs, wallet, QR, charts, contract calls
├── layout.tsx      # fonts and page metadata
└── globals.css
contracts/
└── BlockAttend.sol # the attendance smart contract
lib/
└── blockAttendArtifact.ts  # its compiled ABI and bytecode, used by "Create my attendance contract"
```

If you change the contract, recompile it (the artifact header lists the compiler settings used: solc 0.8.26, optimizer 200 runs, EVM paris) and replace the values in `lib/blockAttendArtifact.ts`.

## Limitations

- Student and class data and the attendance list are kept in the browser only, not read back from the blockchain.
- Absent records are not on-chain.
- Late is sent to the contract the same way as Present.
- A student QR code contains only a name and a wallet address.
- Built for the Sepolia test network, not for real funds.
