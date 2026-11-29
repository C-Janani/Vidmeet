// Usage: npm run make-admin -- someone@example.com
// Promotes an existing, e-mail-verified account to admin from the server terminal (the API has no way to change roles).
import "dotenv/config";
import mongoose from "mongoose";
import { User } from "../models.js";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) { console.error("Usage: npm run make-admin -- someone@example.com"); process.exit(1); }
await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/youtube_app");
const u = await User.findOne({ email });
if (!u) console.error(`No account with the email ${email}. Register it first.`);
else if (!u.emailVerified) console.error("That account has not verified its email yet. Sign in and enter the OTP first.");
else { await User.updateOne({ _id: u._id }, { role: "admin" }); console.log(`${email} is now an admin.`); }
await mongoose.disconnect();
