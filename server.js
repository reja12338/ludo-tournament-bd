require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const publicDir = path.join(__dirname, "public");
app.use(express.static(publicDir));

const DEFAULT_SETTINGS = {
  notice: "স্বাগতম! রুম কোড ছাড়াই সরাসরি ওয়েবসাইটে লুডু খেলুন। বিকাশ ও নগদে ডিপোজিট করলেই অটো ব্যালেন্স এড হবে এবং প্রতি রেফারে বোনাস পাবেন!",
  registerBonus: 20,
  referBonus: 10,
  bkashNumber: "01700000000",
  nagadNumber: "01800000000",
  minDeposit: 20,
  maxDeposit: 25000,
  minWithdraw: 100,
  maxWithdraw: 25000,
  singleDevice: true,
  singleWifi: true
};

const DEFAULT_MATCHES = [
  { id: 1, title: "ফ্রি প্র্যাকটিস ম্যাচ", entry: 0, prize: 2, badge: "ফ্রি খেলুন" },
  { id: 2, title: "স্টার্টার টুর্নামেন্ট", entry: 10, prize: 18, badge: "জনপ্রিয়" },
  { id: 3, title: "সিলভার টুর্নামেন্ট", entry: 25, prize: 45, badge: "ইনস্ট্যান্ট" },
  { id: 4, title: "গোল্ড টুর্নামেন্ট", entry: 50, prize: 92, badge: "হট ম্যাচ" },
  { id: 5, title: "ডায়মন্ড টুর্নামেন্ট", entry: 100, prize: 185, badge: "মেগা উইন" }
];

// MongoDB Schemas & Models
const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: { type: String, required: true, unique: true },
  pass: { type: String, required: true },
  deviceId: { type: String, default: "" },
  banned: { type: Boolean, default: false },
  refCode: { type: String, required: true, unique: true },
  balance: { type: Number, default: 0 },
  totalEarned: { type: Number, default: 0 },
  referCount: { type: Number, default: 0 },
  history: { type: Array, default: [] }
}, { timestamps: true });

const depositSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userName: String,
  userPhone: String,
  method: String,
  senderPhone: String,
  trxId: { type: String, unique: true },
  amount: Number,
  status: { type: String, default: "Approved" },
  time: String
}, { timestamps: true });

const withdrawSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userName: String,
  userPhone: String,
  method: String,
  receivePhone: String,
  amount: Number,
  status: { type: String, default: "Pending" },
  time: String
}, { timestamps: true });

const configSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed, required: true }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);
const Deposit = mongoose.model("Deposit", depositSchema);
const Withdraw = mongoose.model("Withdraw", withdrawSchema);
const Config = mongoose.model("Config", configSchema);

async function initDefaults() {
  const settingsDoc = await Config.findOne({ key: "settings" });
  if (!settingsDoc) {
    await Config.create({ key: "settings", value: DEFAULT_SETTINGS });
  }
  const matchesDoc = await Config.findOne({ key: "matches" });
  if (!matchesDoc) {
    await Config.create({ key: "matches", value: DEFAULT_MATCHES });
  }
}

async function connectDB() {
  if (!MONGO_URI) {
    console.error("MONGO_URI environment variable is missing!");
    return;
  }
  try {
    await mongoose.connect(MONGO_URI);
    console.log("MongoDB connected successfully");
    await initDefaults();
  } catch (err) {
    console.error("MongoDB connection error:", err.message);
  }
}
connectDB();

async function getSettingsDoc() {
  const doc = await Config.findOne({ key: "settings" });
  return { ...DEFAULT_SETTINGS, ...(doc ? doc.value : {}) };
}

async function getMatchesDoc() {
  const doc = await Config.findOne({ key: "matches" });
  return Array.isArray(doc?.value) ? doc.value : DEFAULT_MATCHES;
}

function generateRefCode() {
  return "LK" + Math.floor(100000 + Math.random() * 900000);
}

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    dbConnected: mongoose.connection.readyState === 1
  });
});

// Public bootstrap (settings + matches + leaderboard)
app.get("/api/bootstrap", async (req, res) => {
  try {
    const settings = await getSettingsDoc();
    const matches = await getMatchesDoc();
    const users = await User.find({ banned: { $ne: true } }).select("name totalEarned -_id");
    res.json({ settings, matches, users });
  } catch (err) {
    res.status(500).json({ error: "Failed to load site data" });
  }
});

// Register
app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, phone, pass, deviceId, refCode } = req.body;
    if (!name || !/^01[3-9]\d{8}$/.test(phone || "") || !pass) {
      return res.status(400).json({ error: "সঠিক তথ্য দিন!" });
    }

    const s = await getSettingsDoc();
    if ((s.singleDevice || s.singleWifi) && deviceId) {
      const sameDev = await User.findOne({ deviceId, banned: { $ne: true } });
      if (sameDev) {
        return res.status(400).json({ error: "এই ডিভাইস/নেটওয়ার্ক থেকে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে!" });
      }
    }

    const exists = await User.findOne({ phone });
    if (exists) {
      return res.status(400).json({ error: "এই নাম্বার দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে!" });
    }

    const regBonus = Number(s.registerBonus || 0);
    const refBonus = Number(s.referBonus || 0);
    const cleanRef = (refCode || "").trim().toUpperCase();

    if (cleanRef && refBonus > 0) {
      const referrer = await User.findOne({ refCode: cleanRef, banned: { $ne: true } });
      if (referrer) {
        referrer.balance = Number(referrer.balance || 0) + refBonus;
        referrer.totalEarned = Number(referrer.totalEarned || 0) + refBonus;
        referrer.referCount = Number(referrer.referCount || 0) + 1;
        referrer.history.unshift({
          type: "রেফার বোনাস",
          amount: refBonus,
          status: "Approved",
          detail: `${name} জয়েন করেছে`,
          time: new Date().toLocaleString("bn-BD")
        });
        await referrer.save();
      }
    }

    let uniqueCode = generateRefCode();
    while (await User.findOne({ refCode: uniqueCode })) {
      uniqueCode = generateRefCode();
    }

    const user = await User.create({
      name: name.trim(),
      phone: phone.trim(),
      pass,
      deviceId: deviceId || "",
      banned: false,
      refCode: uniqueCode,
      balance: regBonus,
      totalEarned: regBonus,
      referCount: 0,
      history: regBonus > 0 ? [{
        type: "রেজিস্ট্রেশন বোনাস",
        amount: regBonus,
        status: "Approved",
        detail: "নতুন অ্যাকাউন্ট ওয়েলকাম বোনাস",
        time: new Date().toLocaleString("bn-BD")
      }] : []
    });

    res.status(201).json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "রেজিস্ট্রেশন সম্পন্ন করা যায়নি" });
  }
});

// Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const { phone, pass, deviceId } = req.body;
    const user = await User.findOne({ phone });
    if (!user || user.pass !== pass) {
      return res.status(401).json({ error: "ফোন নাম্বার বা পাসওয়ার্ড ভুল হয়েছে!" });
    }
    if (user.banned) {
      return res.status(403).json({ error: "আপনার অ্যাকাউন্টটি অ্যাডমিন কর্তৃক ব্যান করা হয়েছে!" });
    }

    const s = await getSettingsDoc();
    if ((s.singleDevice || s.singleWifi) && user.deviceId && deviceId && user.deviceId !== deviceId) {
      return res.status(403).json({ error: "এক ডিভাইস/নেটওয়ার্ক থেকে শুধুমাত্র অনুমোদিত অ্যাকাউন্টই চালানো যাবে!" });
    }
    if (!user.deviceId && deviceId) {
      user.deviceId = deviceId;
      await user.save();
    }

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "লগইন করতে সমস্যা হয়েছে" });
  }
});

// Get single user profile
app.get("/api/user/:phone", async (req, res) => {
  try {
    const user = await User.findOne({ phone: req.params.phone });
    if (!user) return res.status(404).json({ error: "ইউজার পাওয়া যায়নি" });
    if (user.banned) return res.status(403).json({ error: "অ্যাকাউন্ট ব্যান করা হয়েছে" });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: "ইউজার তথ্য আনা যায়নি" });
  }
});

// Deposit
app.post("/api/wallet/deposit", async (req, res) => {
  try {
    const { phone, method, amount, senderPhone, trxId } = req.body;
    const s = await getSettingsDoc();
    const minDep = Number(s.minDeposit || 20);
    const maxDep = Number(s.maxDeposit || 25000);
    const amt = Number(amount);
    const cleanTrx = (trxId || "").trim().toUpperCase();

    if (isNaN(amt) || amt < minDep) {
      return res.status(400).json({ error: `সর্বনিম্ন ডিপোজিট ৳${minDep} টাকা!` });
    }
    if (amt > maxDep) {
      return res.status(400).json({ error: `সর্বোচ্চ ডিপোজিট ৳${maxDep} টাকা!` });
    }
    if (!/^01[3-9]\d{8}$/.test(senderPhone || "")) {
      return res.status(400).json({ error: "সঠিক ১১ ডিজিটের সেন্ডার নাম্বার দিন!" });
    }
    if (!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{8,12}$/.test(cleanTrx) \vert{}\vert{} /^(.)\1+$/.test(cleanTrx)) {
      return res.status(400).json({ error: "সঠিক ট্রানজেকশন আইডি (TrxID) দিন!" });
    }

    const usedTrx = await Deposit.findOne({ trxId: cleanTrx });
    if (usedTrx) {
      return res.status(400).json({ error: "এই ট্রানজেকশন আইডি আগেই ব্যবহার করা হয়েছে!" });
    }

    const user = await User.findOne({ phone });
    if (!user || user.banned) {
      return res.status(404).json({ error: "ইউজার পাওয়া যায়নি বা ব্যান করা হয়েছে" });
    }

    const nowStr = new Date().toLocaleString("bn-BD");
    await Deposit.create({
      id: "DEP" + Date.now(),
      userName: user.name,
      userPhone: user.phone,
      method,
      senderPhone,
      trxId: cleanTrx,
      amount: amt,
      status: "Approved",
      time: nowStr
    });

    user.balance = Number(user.balance || 0) + amt;
    user.history.unshift({
      type: `${method} ডিপোজিট (Auto)`,
      amount: amt,
      status: "Approved",
      detail: `TrxID: ${cleanTrx} • From: ${senderPhone}`,
      time: nowStr
    });
    await user.save();

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "ডিপোজিট প্রসেস করতে সমস্যা হয়েছে" });
  }
});

// Withdraw
app.post("/api/wallet/withdraw", async (req, res) => {
  try {
    const { phone, method, receivePhone, amount } = req.body;
    const s = await getSettingsDoc();
    const minWit = Number(s.minWithdraw || 100);
    const maxWit = Number(s.maxWithdraw || 25000);
    const amt = Number(amount);

    if (!/^01[3-9]\d{8}$/.test(receivePhone || "")) {
      return res.status(400).json({ error: "সঠিক ১১ ডিজিটের নাম্বার দিন!" });
    }
    if (isNaN(amt) || amt < minWit) {
      return res.status(400).json({ error: `সর্বনিম্ন উত্তোলন ৳${minWit} টাকা!` });
    }
    if (amt > maxWit) {
      return res.status(400).json({ error: `সর্বোচ্চ উত্তোলন ৳${maxWit} টাকা!` });
    }

    const user = await User.findOne({ phone });
    if (!user || user.banned) {
      return res.status(404).json({ error: "ইউজার পাওয়া যায়নি বা ব্যান করা হয়েছে" });
    }
    if (Number(user.balance || 0) < amt) {
      return res.status(400).json({ error: "আপনার অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই!" });
    }

    const nowStr = new Date().toLocaleString("bn-BD");
    user.balance = Number(user.balance || 0) - amt;
    user.history.unshift({
      type: `${method} উইথড্র`,
      amount: amt,
      status: "Pending",
      detail: `নাম্বার: ${receivePhone} (Pending)`,
      time: nowStr
    });
    await user.save();

    await Withdraw.create({
      id: "WIT" + Date.now(),
      userName: user.name,
      userPhone: user.phone,
      method,
      receivePhone,
      amount: amt,
      status: "Pending",
      time: nowStr
    });

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "উইথড্র রিকোয়েস্ট পাঠানো যায়নি" });
  }
});

// Match entry & win settlement
app.post("/api/match/result", async (req, res) => {
  try {
    const { phone, matchId, outcome } = req.body;
    const user = await User.findOne({ phone });
    if (!user || user.banned) {
      return res.status(404).json({ error: "ইউজার পাওয়া যায়নি" });
    }

    const matches = await getMatchesDoc();
    const tourney = matches.find(m => String(m.id) === String(matchId));
    if (!tourney) {
      return res.status(404).json({ error: "ম্যাচ পাওয়া যায়নি" });
    }

    const entryFee = Number(tourney.entry || 0);
    const prize = Number(tourney.prize || 0);
    const nowStr = new Date().toLocaleString("bn-BD");

    if (outcome === "start") {
      if (entryFee > 0) {
        if (Number(user.balance || 0) < entryFee) {
          return res.status(400).json({ error: "পর্যাপ্ত ব্যালেন্স নেই! অনুগ্রহ করে ডিপোজিট করুন।" });
        }
        user.balance = Number(user.balance || 0) - entryFee;
        user.history.unshift({
          type: "টুর্নামেন্ট এন্ট্রি",
          amount: entryFee,
          status: "Approved",
          detail: tourney.title,
          time: nowStr
        });
        await user.save();
      }
      return res.json({ success: true, user });
    }

    if (outcome === "win") {
      user.balance = Number(user.balance || 0) + prize;
      user.totalEarned = Number(user.totalEarned || 0) + prize;
      user.history.unshift({
        type: "লুডু ম্যাচ উইন",
        amount: prize,
        status: "Approved",
        detail: `${tourney.title} জয়ী`,
        time: nowStr
      });
      await user.save();
    }

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "ম্যাচ রেজাল্ট আপডেট করা যায়নি" });
  }
});

// Admin endpoints
app.get("/api/admin/overview", async (req, res) => {
  try {
    const users = await User.find({}).sort({ createdAt: -1 });
    const withdraws = await Withdraw.find({}).sort({ createdAt: -1 });
    const deposits = await Deposit.find({}).sort({ createdAt: -1 });
    const settings = await getSettingsDoc();
    const matches = await getMatchesDoc();
    res.json({ users, withdraws, deposits, settings, matches });
  } catch (err) {
    res.status(500).json({ error: "অ্যাডমিন ডাটা লোড করা যায়নি" });
  }
});

app.post("/api/admin/users/balance", async (req, res) => {
  try {
    const { phone, delta } = req.body;
    const amtDelta = Number(delta);
    const user = await User.findOne({ phone });
    if (!user) return res.status(404).json({ error: "ইউজার পাওয়া যায়নি" });

    user.balance = Math.max(0, Number(user.balance || 0) + amtDelta);
    user.history.unshift({
      type: amtDelta >= 0 ? "অ্যাডমিন ব্যালেন্স যোগ" : "অ্যাডমিন ব্যালেন্স কর্তন",
      amount: Math.abs(amtDelta),
      status: "Approved",
      detail: "অ্যাডমিন প্যানেল থেকে আপডেটকৃত",
      time: new Date().toLocaleString("bn-BD")
    });
    await user.save();
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "ব্যালেন্স আপডেট ব্যর্থ হয়েছে" });
  }
});

app.post("/api/admin/users/ban", async (req, res) => {
  try {
    const { phone } = req.body;
    const user = await User.findOne({ phone });
    if (!user) return res.status(404).json({ error: "ইউজার পাওয়া যায়নি" });
    user.banned = !user.banned;
    await user.save();
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: "ব্যান স্ট্যাটাস আপডেট ব্যর্থ হয়েছে" });
  }
});

app.delete("/api/admin/users/:phone", async (req, res) => {
  try {
    await User.deleteOne({ phone: req.params.phone });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "ইউজার ডিলিট করা যায়নি" });
  }
});

app.post("/api/admin/withdraws/:id/approve", async (req, res) => {
  try {
    const w = await Withdraw.findOne({ id: req.params.id });
    if (!w || w.status !== "Pending") return res.status(400).json({ error: "রিকোয়েস্ট পাওয়া যায়নি" });
    w.status = "Approved";
    await w.save();

    const user = await User.findOne({ phone: w.userPhone });
    if (user && Array.isArray(user.history)) {
      const hItem = user.history.find(h => h.type.includes("উইথড্র") && Number(h.amount) === Number(w.amount) && h.status === "Pending");
      if (hItem) {
        hItem.status = "Approved";
        hItem.detail = `${w.method} (${w.receivePhone}) পেমেন্ট সম্পন্ন`;
        user.markModified("history");
        await user.save();
      }
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "অ্যাপ্রুভ করা যায়নি" });
  }
});

app.post("/api/admin/withdraws/:id/reject", async (req, res) => {
  try {
    const w = await Withdraw.findOne({ id: req.params.id });
    if (!w || w.status !== "Pending") return res.status(400).json({ error: "রিকোয়েস্ট পাওয়া যায়নি" });
    w.status = "Rejected";
    await w.save();

    const user = await User.findOne({ phone: w.userPhone });
    if (user) {
      user.balance = Number(user.balance || 0) + Number(w.amount || 0);
      user.history.unshift({
        type: "উইথড্র রিফান্ড (Rejected)",
        amount: Number(w.amount),
        status: "Approved",
        detail: "উইথড্র বাতিল হওয়ায় ব্যালেন্স ফেরত এসেছে",
        time: new Date().toLocaleString("bn-BD")
      });
      await user.save();
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "রিজেক্ট করা যায়নি" });
  }
});

app.post("/api/admin/matches", async (req, res) => {
  try {
    const { title, entry, prize } = req.body;
    const matches = await getMatchesDoc();
    const numEntry = Number(entry);
    matches.push({
      id: Date.now(),
      title: (title || "").trim(),
      entry: numEntry,
      prize: Number(prize),
      badge: numEntry === 0 ? "ফ্রি খেলুন" : "নতুন ম্যাচ"
    });
    await Config.findOneAndUpdate({ key: "matches" }, { value: matches }, { upsert: true });
    res.json({ success: true, matches });
  } catch (err) {
    res.status(500).json({ error: "ম্যাচ যুক্ত করা যায়নি" });
  }
});

app.delete("/api/admin/matches/:id", async (req, res) => {
  try {
    const matches = (await getMatchesDoc()).filter(m => String(m.id) !== String(req.params.id));
    await Config.findOneAndUpdate({ key: "matches" }, { value: matches }, { upsert: true });
    res.json({ success: true, matches });
  } catch (err) {
    res.status(500).json({ error: "ম্যাচ ডিলিট করা যায়নি" });
  }
});

app.post("/api/admin/settings", async (req, res) => {
  try {
    const prev = await getSettingsDoc();
    const updated = { ...prev, ...req.body };
    await Config.findOneAndUpdate({ key: "settings" }, { value: updated }, { upsert: true });
    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ error: "সেটিংস সেভ করা যায়নি" });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});
