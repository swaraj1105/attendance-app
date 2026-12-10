"use client";
import { useState, useEffect, useRef } from "react";
import { ethers, isError, type Eip1193Provider } from "ethers";
import { Html5QrcodeScanner } from "html5-qrcode";
import { QRCodeCanvas } from "qrcode.react";
import { BLOCK_ATTEND_ABI, BLOCK_ATTEND_BYTECODE } from "@/lib/blockAttendArtifact";
import { 
  type LucideIcon,
  LayoutDashboard, 
  CheckCircle, 
  Users, 
  Settings, 
  Box, 
  Activity,
  Plus,
  BookOpen,
  Trash2,
  Layers,
  GraduationCap,
  Clock,
  XCircle,
  QrCode,
  Camera,
  FileSpreadsheet,
  CalendarDays,
  Menu,    // NEW: Hamburger Menu
  X        // NEW: Close Icon
} from "lucide-react";
import { 
  LineChart, 
  Line, 
  XAxis, 
  Tooltip, 
  ResponsiveContainer,
  CartesianGrid
} from 'recharts';

// --- GLOBAL CONFIG ---
declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

// Default Sepolia address of the attendance contract. Set NEXT_PUBLIC_CONTRACT_ADDRESS to change the default for
// everyone, or paste an address under Settings to use a different contract in your own browser.
const CONTRACT_STORAGE_KEY = "blockAttend_contract";
const GUIDE_HIDDEN_KEY = "blockAttend_guide_hidden";
const DEFAULT_CONTRACT_ADDRESS =
  process.env.NEXT_PUBLIC_CONTRACT_ADDRESS || "0x18A01DC85d47Ae27467EF75610E6e6CA6866A16E";

const ABI = [
  "function markAttendance(address _student) external",
  "function getAttendanceCount(address _student) external view returns (uint256)",
  "function teacher() external view returns (address)"
];

// Today's date (YYYY-MM-DD) in the user's own time zone.
// toISOString() uses UTC, which gives the wrong day for several hours each day (e.g. before 5:30 AM in India).
const todayLocal = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const SEPOLIA_CHAIN_ID = BigInt(11155111);

// Turn a wallet/contract error into a message a teacher can act on.
const describeTxError = (error: unknown): string => {
  if (isError(error, "ACTION_REJECTED")) return "❌ You rejected the request in MetaMask. Nothing was recorded.";
  if (isError(error, "INSUFFICIENT_FUNDS")) return "❌ Not enough Sepolia ETH to pay for gas. Get test ETH from a Sepolia faucet.";
  if (isError(error, "NETWORK_ERROR")) return "❌ Couldn't reach the network. Check your internet and MetaMask, then try again.";
  if (isError(error, "CALL_EXCEPTION")) {
    return "❌ The contract rejected this transaction. This wallet may not be allowed to mark attendance, or the student's wallet address is invalid.";
  }
  if (error instanceof Error && error.message === "MetaMask not found") return "❌ MetaMask not found. Install the MetaMask extension and reload.";
  return "❌ Transaction failed. Open the browser console for details.";
};

// --- TYPES ---
type Student = { id: string; name: string; wallet: string };
type ClassItem = { id: string; name: string; teacher: string; schedule: string };
type LocalRecord = { studentName: string; className: string; hash: string; date: string; status: string };

type WalletInfo = { chainId: bigint; balance: bigint; teacher: string | null };
type EthereumEvents = {
  on?: (event: string, handler: (arg: unknown) => void) => void;
  removeListener?: (event: string, handler: (arg: unknown) => void) => void;
};

const LOW_BALANCE_WEI = BigInt("1000000000000000"); // 0.001 ETH
const SEPOLIA_FAUCET_URL = "https://cloud.google.com/application/web3/faucet/ethereum/sepolia";
const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [walletAddress, setWalletAddress] = useState("");
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null);
  const [walletRefresh, setWalletRefresh] = useState(0);
  const [contractAddress, setContractAddress] = useState(DEFAULT_CONTRACT_ADDRESS);
  const [contractInput, setContractInput] = useState("");
  const [contractMsg, setContractMsg] = useState<{ ok: boolean; text: string; link?: string } | null>(null);
  const [guideHidden, setGuideHidden] = useState<boolean | null>(null); // null until read from this browser
  const [deployStep, setDeployStep] = useState<"idle" | "wallet" | "mining">("idle");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  
  // NEW: Mobile Menu State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  
  // --- DATA STATE ---
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [recentBlocks, setRecentBlocks] = useState<LocalRecord[]>([]);
  
  // Inputs
  const [selectedStudentWallet, setSelectedStudentWallet] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [attendanceStatus, setAttendanceStatus] = useState("Present");
  const [attendanceDate, setAttendanceDate] = useState(todayLocal());
  
  // New Entry Inputs
  const [newStudentName, setNewStudentName] = useState("");
  const [newStudentWallet, setNewStudentWallet] = useState("");
  const [newClassName, setNewClassName] = useState("");
  const [newTeacherName, setNewTeacherName] = useState("");

  // QR State
  const [isScannerActive, setIsScannerActive] = useState(false);

  // --- CHART STATE ---
  const [chartData, setChartData] = useState([
    { name: 'Mon', count: 0 }, { name: 'Tue', count: 0 }, 
    { name: 'Wed', count: 0 }, { name: 'Thu', count: 0 }, { name: 'Fri', count: 0 }
  ]);

  // --- HELPER: GET COLOR BASED ON STATUS ---
  const getStatusColor = (s: string) => {
    if (s === "Present") return "text-green-400 bg-green-500/10 border border-green-500/20";
    if (s === "Late") return "text-yellow-400 bg-yellow-500/10 border border-yellow-500/20";
    if (s === "Absent") return "text-red-400 bg-red-500/10 border border-red-500/20";
    return "text-slate-400 bg-slate-500/10";
  };

  // --- INITIALIZATION ---
  useEffect(() => {
    const savedStudents = localStorage.getItem("blockAttend_students");
    const savedClasses = localStorage.getItem("blockAttend_classes");
    const savedBlocks = localStorage.getItem("blockAttend_blocks");
    setGuideHidden(localStorage.getItem(GUIDE_HIDDEN_KEY) === "1");
    const savedContract = localStorage.getItem(CONTRACT_STORAGE_KEY);
    if (savedContract && ethers.isAddress(savedContract)) setContractAddress(savedContract);
    
    if (savedStudents) setStudents(JSON.parse(savedStudents));

    if (savedClasses) setClasses(JSON.parse(savedClasses));
    else {
      const dummyClasses = [{ id: "c1", name: "CS-101", teacher: "Dr. Alan", schedule: "Mon 9AM" }];
      setClasses(dummyClasses);
      localStorage.setItem("blockAttend_classes", JSON.stringify(dummyClasses));
    }

    if (savedBlocks) setRecentBlocks(JSON.parse(savedBlocks));
  }, []);

  // --- DYNAMIC CHART ENGINE ---
  useEffect(() => {
    if (recentBlocks.length === 0) return;

    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const counts: Record<string, number> = { Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0 };

    recentBlocks.forEach(block => {
      if (block.status === "Present" || block.status === "Late") {
        const dateObj = new Date(`${block.date}T00:00:00`); // local midnight, so the weekday matches the saved date
        if (!isNaN(dateObj.getTime())) {
          const dayName = days[dateObj.getDay()];
          if (counts[dayName] !== undefined) counts[dayName]++;
        }
      }
    });

    setChartData([
      { name: 'Mon', count: counts.Mon },
      { name: 'Tue', count: counts.Tue },
      { name: 'Wed', count: counts.Wed },
      { name: 'Thu', count: counts.Thu },
      { name: 'Fri', count: counts.Fri }
    ]);
  }, [recentBlocks]);

  // --- WALLET STATUS (network, balance, who the teacher is) ---
  useEffect(() => {
    if (!walletAddress || !window.ethereum) { setWalletInfo(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const provider = new ethers.BrowserProvider(window.ethereum!);
        const network = await provider.getNetwork();
        const balance = await provider.getBalance(walletAddress);
        let teacher: string | null = null;
        if (network.chainId === SEPOLIA_CHAIN_ID) {
          try { teacher = await new ethers.Contract(contractAddress, ABI, provider).teacher(); } catch { teacher = null; }
        }
        if (!cancelled) setWalletInfo({ chainId: network.chainId, balance, teacher });
      } catch (error) {
        console.error(error);
        if (!cancelled) setWalletInfo(null);
      }
    })();
    return () => { cancelled = true; };
  }, [walletAddress, walletRefresh, contractAddress]);

  // Follow account and network changes made inside MetaMask.
  useEffect(() => {
    const eth = window.ethereum as unknown as EthereumEvents | undefined;
    if (!eth?.on || !eth.removeListener) return;
    const onAccounts = (accounts: unknown) => {
      const list = Array.isArray(accounts) ? (accounts as string[]) : [];
      setWalletAddress(list[0] ?? "");
    };
    const onChain = () => setWalletRefresh((n) => n + 1);
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, []);

  // --- ACTIONS ---
  const switchToSepolia = async () => {
    try {
      await window.ethereum?.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
      setWalletRefresh((n) => n + 1);
    } catch (error) {
      console.error(error);
      alert("Couldn't switch the network. Open MetaMask and choose Sepolia from the network list.");
    }
  };

  const saveContract = async () => {
    const entered = contractInput.trim();
    if (!ethers.isAddress(entered)) {
      setContractMsg({ ok: false, text: "That isn't a valid address. It should start with 0x and have 40 more characters." });
      return;
    }
    const addr = ethers.getAddress(entered);
    // If the wallet is on Sepolia, make sure there really is an attendance contract at this address.
    if (window.ethereum && walletAddress) {
      try {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const network = await provider.getNetwork();
        if (network.chainId === SEPOLIA_CHAIN_ID) {
          try { await new ethers.Contract(addr, ABI, provider).teacher(); }
          catch {
            setContractMsg({ ok: false, text: "No attendance contract was found at that address on Sepolia. Check the address and try again." });
            return;
          }
        }
      } catch (error) { console.error(error); }
    }
    selectContract(addr);
    setContractMsg({ ok: true, text: "Contract saved. The app will now use it." });
  };

  // Make an address the contract the app uses, and remember it in this browser.
  const selectContract = (addr: string) => {
    localStorage.setItem(CONTRACT_STORAGE_KEY, addr);
    setContractAddress(addr);
    setContractInput("");
    setWalletRefresh((n) => n + 1);
  };

  // Deploy a new attendance contract from this page; the connected wallet becomes its teacher.
  const deployContract = async () => {
    if (!window.ethereum || !walletAddress) {
      setContractMsg({ ok: false, text: "Connect your wallet first." });
      return;
    }
    setContractMsg(null);
    setDeployStep("wallet");
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const network = await provider.getNetwork();
      if (network.chainId !== SEPOLIA_CHAIN_ID) {
        setContractMsg({ ok: false, text: "Switch MetaMask to the Sepolia network first." });
        return;
      }
      const signer = await provider.getSigner();
      const factory = new ethers.ContractFactory(BLOCK_ATTEND_ABI, BLOCK_ATTEND_BYTECODE, signer);
      const contract = await factory.deploy();
      setDeployStep("mining");
      await contract.waitForDeployment();
      const addr = await contract.getAddress();
      selectContract(addr);
      setContractMsg({ ok: true, text: "Your attendance contract is ready, and your wallet is its teacher. The app is now using it.", link: `https://sepolia.etherscan.io/address/${addr}` });
    } catch (error) {
      console.error(error);
      setContractMsg({ ok: false, text: describeTxError(error) });
    } finally {
      setDeployStep("idle");
    }
  };

  const useDefaultContract = () => {
    localStorage.removeItem(CONTRACT_STORAGE_KEY);
    setContractAddress(DEFAULT_CONTRACT_ADDRESS);
    setContractInput("");
    setWalletRefresh((n) => n + 1);
    setContractMsg({ ok: true, text: "Using the default contract." });
  };

  const connectWallet = async () => {
    if (typeof window.ethereum !== "undefined") {
      try {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const signer = await provider.getSigner();
        setWalletAddress(await signer.getAddress());
      } catch (error) {
        console.error(error);
        alert(isError(error, "ACTION_REJECTED") ? "Wallet connection was cancelled." : "Couldn't connect to MetaMask. Unlock it and try again.");
      }
    } else {
      alert("MetaMask isn't installed. Install the MetaMask browser extension, then reload this page.");
    }
  };

  const addStudent = () => {
    const name = newStudentName.trim();
    const wallet = newStudentWallet.trim();
    if(!name || !wallet) return;
    if(!ethers.isAddress(wallet)) return alert("That doesn't look like a valid wallet address. It should start with 0x and have 40 more characters.");
    if(students.some(s => s.wallet.toLowerCase() === wallet.toLowerCase())) return alert("A student with this wallet address already exists.");
    const newEntry = { id: Date.now().toString(), name, wallet };
    const updated = [...students, newEntry];
    setStudents(updated);
    localStorage.setItem("blockAttend_students", JSON.stringify(updated));
    setNewStudentName(""); setNewStudentWallet("");
  };

  const deleteStudent = (id: string) => {
    if(confirm("Are you sure you want to remove this student?")) {
      const updated = students.filter(s => s.id !== id);
      setStudents(updated);
      localStorage.setItem("blockAttend_students", JSON.stringify(updated));
    }
  };

  const addClass = () => {
    if(!newClassName) return;
    const newEntry = { id: Date.now().toString(), name: newClassName, teacher: newTeacherName, schedule: "Weekly" };
    const updated = [...classes, newEntry];
    setClasses(updated);
    localStorage.setItem("blockAttend_classes", JSON.stringify(updated));
    setNewClassName(""); setNewTeacherName("");
  };

  const deleteClass = (id: string) => {
    if(confirm("Are you sure you want to delete this class?")) {
      const updated = classes.filter(c => c.id !== id);
      setClasses(updated);
      localStorage.setItem("blockAttend_classes", JSON.stringify(updated));
    }
  };

  const downloadCSV = () => {
    if (recentBlocks.length === 0) return alert("There are no attendance records to export yet.");
    const headers = ["Student Name", "Class Name", "Date", "Status", "Blockchain Transaction Hash"];
    const rows = recentBlocks.map(record => [`"${record.studentName}"`, `"${record.className}"`, `"${record.date}"`, `"${record.status}"`, `"${record.hash === "Off-Chain Record" ? "Not on blockchain (saved in this browser only)" : record.hash}"`]);
    const csvContent = [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `BlockAttend_Report_${todayLocal()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const processAttendance = async (studentWallet: string, classId: string, statusType: string, dateOverride?: string) => {
    if (!walletAddress) { alert("Connect your wallet first, using the Connect Wallet button."); return false; }
    const studentObj = students.find(s => s.wallet === studentWallet);
    const classObj = classes.find(c => c.id === classId);
    const sName = studentObj ? studentObj.name : "QR Scanned Student";
    const cName = classObj ? classObj.name : "Unknown Class";
    const finalDate = dateOverride || todayLocal();

    setLoading(true);
    try {
      let txHash = "Off-Chain Record";
      if (statusType === "Absent") {
        setStatus("💾 Saving the absence in this browser...");
        await new Promise(r => setTimeout(r, 800));
      } else {
        setStatus("⛓️ Saving to the blockchain. Confirm in MetaMask, then wait a few seconds...");
        if (!window.ethereum) throw new Error("MetaMask not found");
        const provider = new ethers.BrowserProvider(window.ethereum);
        const network = await provider.getNetwork();
        if (network.chainId !== SEPOLIA_CHAIN_ID) {
          setStatus("❌ Wrong network. Switch MetaMask to the Sepolia test network and try again.");
          return false;
        }
        const signer = await provider.getSigner();
        const contract = new ethers.Contract(contractAddress, ABI, signer);
        const tx = await contract.markAttendance(studentWallet);
        await tx.wait(); 
        txHash = tx.hash;
      }
      const newRecord = { studentName: sName, className: cName, hash: txHash, date: finalDate, status: statusType };
      const updatedBlocks = [newRecord, ...recentBlocks];
      setRecentBlocks(updatedBlocks);
      localStorage.setItem("blockAttend_blocks", JSON.stringify(updatedBlocks));
      setStatus(`✅ ${sName} Marked ${statusType} for ${finalDate}!`);
      return true;
    } catch (error) {
      console.error(error);
      setStatus(describeTxError(error));
      return false;
    } finally {
        setLoading(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!selectedStudentWallet || !selectedClassId || !attendanceDate) return alert("Please choose a class, a student and a date.");
    await processAttendance(selectedStudentWallet, selectedClassId, attendanceStatus, attendanceDate);
  };

  // The camera scanner is created once, when it starts. It calls this ref so it always uses the latest
  // students, classes, selected class and wallet, instead of the copy from the moment Start Camera was pressed.
  const scanHandlerRef = useRef<(decodedText: string) => void>(() => {});

  useEffect(() => {
    if (activeTab === "qr" && isScannerActive) {
        const scanner = new Html5QrcodeScanner("reader", { fps: 10, qrbox: { width: 250, height: 250 } }, false);
        scanner.render((decodedText) => { scanHandlerRef.current(decodedText); scanner.clear(); setIsScannerActive(false); }, (error) => console.warn(error));
        return () => { scanner.clear().catch(error => console.error(error)); };
    }
  }, [activeTab, isScannerActive]);

  const handleScanSuccess = async (decodedText: string) => {
    try {
        const data = JSON.parse(decodedText);
        if(data.wallet) {
            const targetClass = selectedClassId || (classes[0] ? classes[0].id : "");
            if(!targetClass) return alert("Please add a class first, on the Classes tab.");
            if(confirm(`Found Student: ${data.name || "Unknown"}\nWallet: ${data.wallet}\n\nMark Present for TODAY?`)) {
                 await processAttendance(data.wallet, targetClass, "Present", todayLocal());
            }
        }
    } catch {
        if(decodedText.startsWith("0x")) {
             const targetClass = selectedClassId || (classes[0] ? classes[0].id : "");
             if(confirm(`Scanned Wallet: ${decodedText}\nMark Present?`)) {
                await processAttendance(decodedText, targetClass, "Present");
             }
        } else {
            alert("That isn't a BlockAttend student QR code.");
        }
    }
  };

  useEffect(() => {
    scanHandlerRef.current = handleScanSuccess;
  });

  // --- SETUP GUIDE ---
  const isTeacher = !!walletInfo?.teacher && walletInfo.teacher.toLowerCase() === walletAddress.toLowerCase();
  const guideSteps: { title: string; hint: string; done: boolean; actionLabel: string; run: () => void }[] = [
    { title: "Connect your wallet", hint: "Use MetaMask. It signs every attendance entry.", done: !!walletAddress, actionLabel: "Connect Wallet", run: connectWallet },
    { title: "Switch to the Sepolia network", hint: "Attendance is recorded on Sepolia, a free test network.", done: walletInfo?.chainId === SEPOLIA_CHAIN_ID, actionLabel: "Switch to Sepolia", run: switchToSepolia },
    {
      title: "Set up your attendance contract",
      hint: walletInfo?.teacher && !isTeacher
        ? `This contract belongs to another wallet (${shortAddress(walletInfo.teacher)}). Switch account in MetaMask, or create your own contract in Settings.`
        : "Create your own contract in Settings, or paste an existing one. Your wallet becomes its teacher.",
      done: isTeacher, actionLabel: "Open Settings", run: () => setActiveTab("settings"),
    },
    { title: "Add your students", hint: "Each student needs a name and a wallet address. A demo class (CS-101) is included; edit it under Classes.", done: students.length > 0, actionLabel: "Add students", run: () => setActiveTab("students") },
    { title: "Mark your first attendance", hint: "Pick a class and a student, or scan their QR code.", done: recentBlocks.length > 0, actionLabel: "Mark attendance", run: () => setActiveTab("attendance") },
  ];
  const guideDone = guideSteps.filter((step) => step.done).length;
  const guideCurrent = guideSteps.findIndex((step) => !step.done);

  const setGuideVisible = (visible: boolean) => {
    setGuideHidden(!visible);
    if (visible) localStorage.removeItem(GUIDE_HIDDEN_KEY);
    else localStorage.setItem(GUIDE_HIDDEN_KEY, "1");
  };

  const SidebarItem = ({ id, icon: Icon, label }: { id: string; icon: LucideIcon; label: string }) => (
    <button 
      onClick={() => { setActiveTab(id); setIsMobileMenuOpen(false); }} 
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === id ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20" : "text-slate-400 hover:text-white"}`}
    >
      <Icon size={18} /> <span className="font-medium text-sm">{label}</span>
    </button>
  );

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-200 flex flex-col md:flex-row font-sans relative overflow-x-hidden">
      
      {/* --- MOBILE HEADER --- */}
      <div className="md:hidden flex justify-between items-center p-4 bg-[#1e293b]/90 backdrop-blur-md border-b border-slate-700/50 sticky top-0 z-50">
        <div className="flex items-center gap-2 text-cyan-400">
          <Box size={24} />
          <span className="text-xl font-bold text-white tracking-tight">BlockAttend</span>
        </div>
        <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="text-white p-2">
          {isMobileMenuOpen ? <X size={24}/> : <Menu size={24}/>}
        </button>
      </div>

      {/* --- OVERLAY FOR MOBILE --- */}
      {isMobileMenuOpen && (
        <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* --- SIDEBAR (Responsive) --- */}
      <aside className={`
        fixed top-0 left-0 h-full w-64 bg-[#1e293b] md:bg-[#1e293b]/50 md:backdrop-blur-xl 
        border-r border-slate-700/50 flex flex-col p-5 z-50 transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"} md:translate-x-0 md:static
      `}>
        <div className="hidden md:flex items-center gap-2 mb-10 text-cyan-400">
          <Box size={24} />
          <span className="text-xl font-bold text-white tracking-tight">BlockAttend</span>
        </div>

        <nav className="space-y-1 mt-10 md:mt-0">
          <SidebarItem id="dashboard" icon={LayoutDashboard} label="Dashboard" />
          <SidebarItem id="attendance" icon={CheckCircle} label="Mark Attendance" />
          <SidebarItem id="qr" icon={QrCode} label="QR Scanner" />
          <SidebarItem id="students" icon={Users} label="Students" />
          <SidebarItem id="classes" icon={BookOpen} label="Classes" />
          <SidebarItem id="settings" icon={Settings} label="Settings" />
        </nav>

        <div className="mt-auto pt-6 border-t border-slate-700/50">
          <button onClick={connectWallet} className="flex items-center gap-3 text-xs font-medium text-slate-400 hover:text-white transition-colors w-full">
            <div className={`w-2 h-2 rounded-full ${walletAddress ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className="truncate">{walletAddress ? `Connected: ${walletAddress.slice(0,4)}...` : "Connect Wallet"}</span>
          </button>
        </div>
      </aside>

      {/* --- MAIN CONTENT --- */}
      <main className="flex-1 p-4 md:p-8 w-full overflow-hidden">
        
        {/* Header Section */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
          <h1 className="text-2xl font-bold text-white capitalize">{activeTab === 'qr' ? 'QR Manager' : activeTab}</h1>
          <div className="flex items-center gap-3">
             <div className="text-xs font-mono text-green-400 bg-green-900/20 px-3 py-1 rounded-full border border-green-900/50 flex items-center gap-2">
               <Activity size={12} /> Sepolia Test Network
             </div>
          </div>
        </header>

        {/* Wallet status: tells the user what to do next */}
        {(() => {
          const base = "mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm";
          const btn = "shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition-colors";
          const info = "border-sky-800/60 bg-sky-900/20 text-sky-200";
          const warn = "border-amber-700/60 bg-amber-900/20 text-amber-200";
          const ok = "border-emerald-800/60 bg-emerald-900/20 text-emerald-200";
          // The setup guide on the dashboard already has a Connect Wallet step, so don't repeat it there.
          if (!walletAddress && activeTab === "dashboard" && guideHidden === false && guideDone < guideSteps.length) return null;
          if (!walletAddress) return (
            <div role="status" className={`${base} ${info}`}>
              <span>Connect your wallet to get started. You need MetaMask on the Sepolia test network.</span>
              <button onClick={connectWallet} className={btn}>Connect Wallet</button>
            </div>
          );
          if (!walletInfo) return <div role="status" className={`${base} ${info}`}>Checking your wallet…</div>;
          if (walletInfo.chainId !== SEPOLIA_CHAIN_ID) return (
            <div role="status" className={`${base} ${warn}`}>
              <span>MetaMask is on the wrong network. Attendance is recorded on Sepolia.</span>
              <button onClick={switchToSepolia} className={btn}>Switch to Sepolia</button>
            </div>
          );
          if (!walletInfo.teacher) return (
            <div role="status" className={`${base} ${warn}`}>
              <span>Couldn&apos;t find the attendance contract at {shortAddress(contractAddress)} on Sepolia. Check the contract address under Settings, or create a new one there.</span>
              <button onClick={() => setActiveTab("settings")} className={btn}>Open Settings</button>
            </div>
          );
          if (walletInfo.teacher.toLowerCase() !== walletAddress.toLowerCase()) return (
            <div role="status" className={`${base} ${warn}`}>
              <span>View only. This wallet ({shortAddress(walletAddress)}) can&apos;t mark attendance. Only the teacher wallet ({shortAddress(walletInfo.teacher)}) can. Switch account in MetaMask.</span>
            </div>
          );
          if (walletInfo.balance < LOW_BALANCE_WEI) return (
            <div role="status" className={`${base} ${warn}`}>
              <span>You&apos;re the teacher, but you&apos;re low on Sepolia ETH ({Number(ethers.formatEther(walletInfo.balance)).toFixed(4)}). You need a little to pay for each entry.</span>
              <a href={SEPOLIA_FAUCET_URL} target="_blank" rel="noopener noreferrer" className={btn}>Get free test ETH</a>
            </div>
          );
          return (
            <div role="status" className={`${base} ${ok}`}>
              Ready. Connected as the teacher ({shortAddress(walletAddress)}) on Sepolia.
            </div>
          );
        })()}

        {/* --- CONTENT TABS --- */}
        {activeTab === "dashboard" && guideHidden === false && guideDone < guideSteps.length && (
          <section aria-label="Setup guide" className="mb-6 rounded-2xl border border-slate-700 bg-slate-800 p-4 sm:p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h2 className="text-lg font-bold text-white">Get started</h2>
                <p className="text-xs text-slate-400">{guideDone} of {guideSteps.length} steps done</p>
              </div>
              <button onClick={() => setGuideVisible(false)} className="shrink-0 text-xs text-slate-400 hover:text-white underline underline-offset-2">Hide guide</button>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-700 mb-4 overflow-hidden" aria-hidden>
              <div className="h-full rounded-full bg-cyan-500 transition-all" style={{ width: `${(guideDone / guideSteps.length) * 100}%` }} />
            </div>
            <ol className="space-y-2">
              {guideSteps.map((step, i) => (
                <li key={step.title} className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border px-3 py-3 ${i === guideCurrent ? "border-cyan-700/60 bg-cyan-900/10" : "border-slate-700/60"}`}>
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    {step.done
                      ? <CheckCircle size={18} className="mt-0.5 shrink-0 text-emerald-400" aria-label="Done" />
                      : <span className={`mt-0.5 shrink-0 w-[18px] h-[18px] rounded-full border-2 ${i === guideCurrent ? "border-cyan-400" : "border-slate-600"}`} aria-label="Not done yet" />}
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold ${step.done ? "text-slate-500 line-through" : "text-white"}`}>{step.title}</p>
                      {!step.done && <p className="text-xs text-slate-400">{step.hint}</p>}
                    </div>
                  </div>
                  {i === guideCurrent && (
                    <button onClick={step.run} className="shrink-0 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-4 py-1.5 text-xs font-bold text-white">{step.actionLabel}</button>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        {activeTab === "dashboard" && (
          <div className="space-y-6">
            {/* Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
              <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 relative overflow-hidden group hover:border-blue-500/50 transition-all">
                <div className="relative z-10"><div className="text-slate-400 text-xs uppercase tracking-wider font-bold mb-1">Students</div><div className="text-3xl font-black text-white">{students.length}</div></div>
                <div className="absolute right-0 bottom-0 p-4 opacity-10 group-hover:opacity-20 group-hover:scale-110 transition-all"><Users size={64} className="text-blue-400" /></div>
              </div>
              <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 relative overflow-hidden group hover:border-purple-500/50 transition-all">
                <div className="relative z-10"><div className="text-slate-400 text-xs uppercase tracking-wider font-bold mb-1">Classes</div><div className="text-3xl font-black text-white">{classes.length}</div></div>
                <div className="absolute right-0 bottom-0 p-4 opacity-10 group-hover:opacity-20 group-hover:scale-110 transition-all"><Box size={64} className="text-purple-400" /></div>
              </div>
              <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 relative overflow-hidden group hover:border-cyan-500/50 transition-all">
                <div className="relative z-10"><div className="text-slate-400 text-xs uppercase tracking-wider font-bold mb-1">Saved on Blockchain</div><div className="text-3xl font-black text-cyan-400">{recentBlocks.filter(b => b.hash !== "Off-Chain Record").length}</div></div>
                <div className="absolute right-0 bottom-0 p-4 opacity-10 group-hover:opacity-20 group-hover:scale-110 transition-all"><Activity size={64} className="text-cyan-400" /></div>
              </div>
              <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 relative overflow-hidden group hover:border-green-500/50 transition-all">
                <div className="relative z-10"><div className="text-slate-400 text-xs uppercase tracking-wider font-bold mb-1">Present Today</div><div className="text-3xl font-black text-green-400">{recentBlocks.filter(b => b.date === todayLocal() && b.status === 'Present').length}</div></div>
                <div className="absolute right-0 bottom-0 p-4 opacity-10 group-hover:opacity-20 group-hover:scale-110 transition-all"><CheckCircle size={64} className="text-green-400" /></div>
              </div>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Recent Activity Table */}
              <div className="lg:col-span-2 bg-slate-800 rounded-2xl border border-slate-700 p-6 shadow-xl">
                 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-4">
                    <h3 className="text-lg font-bold text-white flex items-center gap-2"><Layers size={18} className="text-slate-400"/> Recent Activity</h3>
                    <button onClick={downloadCSV} className="flex items-center gap-2 px-3 py-1 bg-green-600/20 hover:bg-green-600/30 text-green-400 border border-green-600/30 rounded-lg text-xs font-bold transition-all w-full sm:w-auto justify-center"><FileSpreadsheet size={14} /> Download Report</button>
                 </div>
                 <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm text-slate-400 min-w-[500px]">
                    <thead className="text-xs uppercase bg-slate-900/50 text-slate-500"><tr><th className="p-3">Student</th><th className="p-3">Class</th><th className="p-3">Date</th><th className="p-3">Status</th></tr></thead>
                    <tbody>
                      {recentBlocks.slice(0,5).map((block, i) => (
                        <tr key={i} className="border-b border-slate-700/50">
                            <td className="p-3 text-white">{block.studentName}</td>
                            <td className="p-3">{block.className}</td>
                            <td className="p-3 text-slate-500">{block.date}</td>
                            <td className="p-3">
                                <span className={`px-2 py-1 rounded text-xs font-bold ${getStatusColor(block.status)}`}>
                                    {block.status}
                                </span>
                            </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                 </div>
              </div>
              
              {/* Chart */}
              <div className="bg-slate-800 rounded-2xl border border-slate-700 p-6 shadow-xl">
                 <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2"><Activity size={18} className="text-slate-400"/> Attendance by Weekday</h3>
                 <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                      <XAxis dataKey="name" stroke="#64748b" />
                      <Tooltip contentStyle={{backgroundColor:'#1e293b', border:'1px solid #334155', borderRadius:'8px'}} itemStyle={{color:'#22d3ee'}} />
                      <Line type="monotone" dataKey="count" stroke="#22d3ee" strokeWidth={3} dot={{r:4, fill:"#0f172a", strokeWidth:2}} />
                    </LineChart>
                  </ResponsiveContainer>
                 </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "qr" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="bg-slate-800 p-6 md:p-8 rounded-2xl border border-slate-700 shadow-2xl">
                <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2"><Camera className="text-cyan-400"/> Teacher Scanner</h2>
                <div className="bg-black/50 p-4 rounded-xl border border-slate-600 min-h-[300px] flex items-center justify-center relative overflow-hidden">
                    {isScannerActive ? <div id="reader" className="w-full"></div> : <div className="text-center"><QrCode size={48} className="mx-auto text-slate-600 mb-2"/><p className="text-slate-500 text-sm">Camera is inactive</p></div>}
                </div>
                <div className="mt-4 flex gap-3">
                    {!isScannerActive ? <button onClick={() => setIsScannerActive(true)} className="w-full bg-cyan-600 hover:bg-cyan-500 text-white py-3 rounded-xl font-bold transition-all">Start Camera</button> : <button onClick={() => setIsScannerActive(false)} className="w-full bg-red-600 hover:bg-red-500 text-white py-3 rounded-xl font-bold transition-all">Stop Camera</button>}
                </div>
            </div>
            <div className="bg-slate-800 p-6 md:p-8 rounded-2xl border border-slate-700 shadow-2xl">
                <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2"><QrCode className="text-purple-400"/> Student ID Generator</h2>
                <div className="space-y-4">
                    <select className="w-full bg-slate-900 border border-slate-600 rounded-lg p-3 text-white outline-none" onChange={(e) => setSelectedStudentWallet(e.target.value)} value={selectedStudentWallet}>
                        <option value="">-- Select Student --</option>
                        {students.map(s => <option key={s.id} value={s.wallet}>{s.name}</option>)}
                    </select>
                    <div className="bg-white p-6 rounded-xl flex items-center justify-center min-h-[200px]">
                        {selectedStudentWallet ? (
                            <div className="text-center">
                                <QRCodeCanvas value={JSON.stringify({ wallet: selectedStudentWallet, name: students.find(s => s.wallet === selectedStudentWallet)?.name })} size={180} bgColor={"#ffffff"} fgColor={"#000000"} level={"H"} />
                                <p className="mt-2 text-black font-bold text-xs">SCAN TO MARK PRESENT</p>
                            </div>
                        ) : (<div className="text-slate-400 text-sm">QR Code will appear here</div>)}
                    </div>
                </div>
            </div>
          </div>
        )}

        {activeTab === "attendance" && (
          <div className="max-w-xl mx-auto bg-slate-800 p-6 md:p-8 rounded-2xl border border-slate-700 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-6 flex items-center gap-2"><CheckCircle className="text-cyan-400" /> Mark Attendance</h2>
            <form onSubmit={handleManualSubmit} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className="block text-sm font-medium text-slate-400 mb-2">Class</label><select className="w-full bg-slate-900 border border-slate-600 rounded-lg p-3 text-white outline-none" onChange={(e) => setSelectedClassId(e.target.value)} value={selectedClassId}><option value="">-- Select --</option>{classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}</select></div>
                <div><label className="block text-sm font-medium text-slate-400 mb-2">Student</label><select className="w-full bg-slate-900 border border-slate-600 rounded-lg p-3 text-white outline-none" onChange={(e) => setSelectedStudentWallet(e.target.value)} value={selectedStudentWallet}><option value="">-- Select --</option>{students.map((s) => (<option key={s.id} value={s.wallet}>{s.name}</option>))}</select></div>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-slate-400 mb-2">Date (Defaults to Today)</label>
                <div className="relative">
                    <input type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} className="w-full bg-slate-900 border border-slate-600 rounded-lg p-3 text-white outline-none pl-10" />
                    <CalendarDays className="absolute left-3 top-3.5 text-slate-500" size={18} />
                </div>
              </div>

              <div><label className="block text-sm font-medium text-slate-400 mb-2">Status</label><div className="grid grid-cols-3 gap-3">
                    <button type="button" onClick={() => setAttendanceStatus("Present")} className={`p-3 rounded-lg border flex flex-col items-center gap-1 ${attendanceStatus === "Present" ? "bg-green-500/20 border-green-500 text-green-400" : "bg-slate-900 border-slate-700 text-slate-400"}`}><CheckCircle size={20} /> <span className="text-xs font-bold">Present</span></button>
                    <button type="button" onClick={() => setAttendanceStatus("Late")} className={`p-3 rounded-lg border flex flex-col items-center gap-1 ${attendanceStatus === "Late" ? "bg-yellow-500/20 border-yellow-500 text-yellow-400" : "bg-slate-900 border-slate-700 text-slate-400"}`}><Clock size={20} /> <span className="text-xs font-bold">Late</span></button>
                    <button type="button" onClick={() => setAttendanceStatus("Absent")} className={`p-3 rounded-lg border flex flex-col items-center gap-1 ${attendanceStatus === "Absent" ? "bg-red-500/20 border-red-500 text-red-400" : "bg-slate-900 border-slate-700 text-slate-400"}`}><XCircle size={20} /> <span className="text-xs font-bold">Absent</span></button>
              </div></div>
              <button type="submit" disabled={loading} className={`w-full py-4 rounded-xl font-bold text-white transition-all ${loading ? "bg-slate-600 cursor-wait" : "bg-gradient-to-r from-cyan-600 to-blue-600 hover:scale-[1.02] shadow-lg shadow-cyan-500/20"}`}>{loading ? "Processing..." : attendanceStatus === "Absent" ? "Record Absence" : "Mark Attendance"}</button>
            </form>
            {status && <div className="mt-6 p-4 bg-slate-900 rounded-lg border border-slate-700 text-center text-sm text-cyan-400 font-mono animate-pulse">{status}</div>}
          </div>
        )}

        {activeTab === "students" && (
            <div className="bg-slate-800 rounded-xl border border-slate-700 p-6 overflow-hidden">
                <h3 className="text-lg font-bold text-white mb-6 flex items-center gap-2"><GraduationCap className="text-blue-400"/> Student Directory</h3>
                <div className="flex flex-col md:flex-row gap-3 mb-6 bg-slate-900 p-4 rounded-lg border border-slate-700"><input placeholder="Name" className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-white flex-1" value={newStudentName} onChange={(e) => setNewStudentName(e.target.value)} /><input placeholder="Wallet (0x...)" className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-white flex-1 font-mono" value={newStudentWallet} onChange={(e) => setNewStudentWallet(e.target.value)} /><button onClick={addStudent} className="bg-cyan-600 text-white px-4 rounded flex items-center gap-2 justify-center"><Plus size={16} /> Add</button></div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-400 min-w-[500px]"><thead className="bg-slate-900/50"><tr><th className="p-3">Name</th><th className="p-3">Wallet</th><th className="p-3 text-right">Action</th></tr></thead><tbody>{students.map((s) => (<tr key={s.id} className="border-b border-slate-700/50 hover:bg-slate-700/20"><td className="p-3 text-white">{s.name}</td><td className="p-3 font-mono">{s.wallet}</td><td className="p-3 text-right"><button onClick={() => deleteStudent(s.id)} className="text-red-500 hover:text-red-400 p-2"><Trash2 size={16} /></button></td></tr>))}</tbody></table>
                </div>
            </div>
        )}

        {activeTab === "classes" && (
             <div className="bg-slate-800 rounded-xl border border-slate-700 p-6 overflow-hidden">
                <h3 className="text-lg font-bold text-white mb-6 flex items-center gap-2"><BookOpen className="text-purple-400"/> Class Management</h3>
                <div className="flex flex-col md:flex-row gap-3 mb-6 bg-slate-900 p-4 rounded-lg border border-slate-700"><input placeholder="Class Name" className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-white flex-1" value={newClassName} onChange={(e) => setNewClassName(e.target.value)} /><input placeholder="Teacher" className="bg-slate-800 border border-slate-700 rounded px-3 py-2 text-white flex-1" value={newTeacherName} onChange={(e) => setNewTeacherName(e.target.value)} /><button onClick={addClass} className="bg-purple-600 text-white px-4 rounded flex items-center gap-2 justify-center"><Plus size={16} /> Create</button></div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-400 min-w-[500px]"><thead className="bg-slate-900/50"><tr><th className="p-3">Class</th><th className="p-3">Teacher</th><th className="p-3">Schedule</th><th className="p-3 text-right">Action</th></tr></thead><tbody>{classes.map((c) => (<tr key={c.id} className="border-b border-slate-700/50 hover:bg-slate-700/20"><td className="p-3 text-white font-bold">{c.name}</td><td className="p-3">{c.teacher}</td><td className="p-3">{c.schedule}</td><td className="p-3 text-right"><button onClick={() => deleteClass(c.id)} className="text-red-500 hover:text-red-400 p-2"><Trash2 size={16} /></button></td></tr>))}</tbody></table>
                </div>
             </div>
        )}

        {activeTab === "settings" && (
            <div className="max-w-2xl mx-auto">
              <div className="bg-slate-800 rounded-xl border border-slate-700 p-8 mb-6 shadow-xl">
                <h3 className="text-lg font-bold text-white mb-1 flex items-center gap-2"><Settings size={20}/> Attendance Contract</h3>
                <p className="text-xs text-slate-400 mb-4">Attendance is recorded on this Sepolia contract. Only the teacher wallet of the contract can mark attendance.</p>
                <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 mb-4">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <span className="text-xs uppercase tracking-wider text-slate-500">Current contract</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
                      {contractAddress.toLowerCase() === DEFAULT_CONTRACT_ADDRESS.toLowerCase() ? "Default" : "Custom"}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-slate-200 break-all">{contractAddress}</p>
                  {walletInfo?.teacher && (
                    <p className="mt-3 text-xs text-slate-400">Teacher wallet: <span className="font-mono text-slate-300 break-all">{walletInfo.teacher}</span></p>
                  )}
                </div>
                <label htmlFor="contract-input" className="block text-xs text-slate-400 mb-2">Use a different contract</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input id="contract-input" value={contractInput} onChange={(e) => { setContractInput(e.target.value); setContractMsg(null); }} placeholder="Paste a contract address (0x…)" spellCheck={false} autoComplete="off" className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-500" />
                  <button onClick={saveContract} disabled={!contractInput.trim()} className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-white px-5 py-2 rounded-lg text-sm font-bold">Save</button>
                </div>
                {contractAddress.toLowerCase() !== DEFAULT_CONTRACT_ADDRESS.toLowerCase() && (
                  <button onClick={useDefaultContract} className="mt-3 text-xs text-cyan-400 hover:text-cyan-300 underline underline-offset-2">Go back to the default contract</button>
                )}
                <div className="mt-6 pt-6 border-t border-slate-700">
                  <h4 className="text-sm font-bold text-white mb-1">Don&apos;t have a contract yet?</h4>
                  <p className="text-xs text-slate-400 mb-3">Create your own. Your connected wallet becomes its teacher. You confirm one transaction in MetaMask and pay a small amount of Sepolia test ETH for gas. No other tools needed.</p>
                  <button onClick={deployContract} disabled={deployStep !== "idle" || !walletAddress || walletInfo?.chainId !== SEPOLIA_CHAIN_ID} className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white px-5 py-2 rounded-lg text-sm font-bold">
                    {deployStep === "wallet" ? "Confirm in MetaMask…" : deployStep === "mining" ? "Creating your contract…" : "Create my attendance contract"}
                  </button>
                  {!walletAddress && <p className="mt-2 text-xs text-slate-500">Connect your wallet first.</p>}
                  {walletAddress && walletInfo && walletInfo.chainId !== SEPOLIA_CHAIN_ID && <p className="mt-2 text-xs text-slate-500">Switch MetaMask to Sepolia first (use the button at the top of the page).</p>}
                </div>
                {contractMsg && (
                  <p role="status" className={`mt-4 text-xs ${contractMsg.ok ? "text-emerald-400" : "text-amber-400"}`}>
                    {contractMsg.text}
                    {contractMsg.link && <> <a href={contractMsg.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">View on Etherscan</a></>}
                  </p>
                )}
              </div>
              {guideHidden && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800 rounded-xl border border-slate-700 p-5 mb-6 shadow-xl">
                  <p className="text-sm text-slate-300">The setup guide is hidden.</p>
                  <button onClick={() => { setGuideVisible(true); setActiveTab("dashboard"); }} className="shrink-0 rounded-lg bg-slate-700 hover:bg-slate-600 px-4 py-2 text-xs font-bold text-white">Show the setup guide</button>
                </div>
              )}
              <div className="bg-slate-800 rounded-xl border border-slate-700 p-8 mb-6 shadow-xl"><h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2"><Settings size={20}/> System Settings</h3><div className="flex flex-col sm:flex-row items-center justify-between bg-red-500/10 border border-red-500/20 p-4 rounded-xl gap-4"><div><h4 className="text-red-400 font-bold">Factory Reset</h4><p className="text-xs text-red-300/50">Deletes all students, classes, records and your saved contract from this browser.</p></div><button onClick={() => { if (confirm("Reset everything?\n\nThis permanently deletes all students, classes and attendance history saved in this browser, and any contract address you saved. Records already on the blockchain are not affected.")) { localStorage.clear(); location.reload(); } }} className="bg-red-500 text-white px-6 py-2 rounded-lg font-bold flex items-center gap-2 w-full sm:w-auto justify-center"><Trash2 size={16} /> Reset</button></div></div></div>
        )}

      </main>
    </div>
  );
}
