require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// JSON ও Form ডেটা পার্স করার মিডলওয়্যার
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 'public' ফোল্ডারের স্ট্যাটিক ফাইল (index.html, admin.html ইত্যাদি) সার্ভ করা
const publicDir = path.join(__dirname, "public");
app.use(express.static(publicDir));

// Render হেলথ চেক বা স্ট্যাটাস এন্ডপয়েন্ট
app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    message: "Server is running on Render",
    timestamp: new Date().toISOString()
  });
});

// এখানে পরবর্তীতে আপনার ডাটাবেস (MongoDB / PostgreSQL / API) রাউট যুক্ত করতে পারবেন
// উদাহরণ:
// app.use("/api/auth", require("./routes/auth"));
// app.use("/api/wallet", require("./routes/wallet"));

// কোনো API রাউট না মিললে 404 JSON রিটার্ন করা
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// রুট পাথে index.html সার্ভ করা (এবং অজানা সাধারণ পাথে ফলব্যাক)
app.get("*", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

// সার্ভার চালু করা
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});
