// Single source of truth for plans, prices, validity and limits
export const PERIODS = {
  monthly: { days: 30, label: "Monthly" },
  quarterly: { days: 90, label: "Quarterly (3 months)" },
  yearly: { days: 365, label: "Yearly" },
};

export const PLANS = {
  free:   { name: "Free",   rank: 0, price: { monthly: 0,   quarterly: 0,   yearly: 0 },    quality: 480,  downloadsPerDay: 1, downloadsPerMonth: 10, concurrent: 1,  watchMinutesPerDay: 60,   premium: false, adFree: false, offline: false, priority: false, courses: false, fast: false },
  bronze: { name: "Bronze", rank: 1, price: { monthly: 99,  quarterly: 249, yearly: 899 },  quality: 720,  downloadsPerDay: 5, downloadsPerMonth: 60, concurrent: 2,  watchMinutesPerDay: null, premium: true,  adFree: true,  offline: true,  priority: false, courses: false, fast: false },
  silver: { name: "Silver", rank: 2, price: { monthly: 199, quarterly: 549, yearly: 1899 }, quality: 1080, downloadsPerDay: 15, downloadsPerMonth: 200, concurrent: 3, watchMinutesPerDay: null, premium: true,  adFree: true,  offline: true,  priority: true,  courses: true,  fast: false },
  gold:   { name: "Gold",   rank: 3, price: { monthly: 299, quarterly: 799, yearly: 2799 }, quality: 2160, downloadsPerDay: 50, downloadsPerMonth: 600, concurrent: 5, watchMinutesPerDay: null, premium: true,  adFree: true,  offline: true,  priority: true,  courses: true,  fast: true },
};

const yn = (v) => (v ? "Yes" : "No");
const rows = [
  ["Streaming quality", (p) => (p.quality >= 2160 ? "4K" : p.quality + "p")],
  ["Premium videos", (p) => (p.premium ? "Unlimited access" : "Not included")],
  ["Daily watch time", (p) => (p.watchMinutesPerDay ? p.watchMinutesPerDay + " min" : "Unlimited")],
  ["Downloads per day", (p) => p.downloadsPerDay],
  ["Downloads per month", (p) => p.downloadsPerMonth],
  ["Simultaneous downloads", (p) => p.concurrent],
  ["Offline downloads", (p) => (p.offline ? "Yes" : "Limited")],
  ["Ad-free viewing", (p) => yn(p.adFree)],
  ["Priority content access", (p) => yn(p.priority)],
  ["Faster streaming", (p) => yn(p.fast)],
  ["Exclusive premium courses", (p) => yn(p.courses)],
];
export const compare = () => rows.map(([label, fn]) => ({ label, values: Object.fromEntries(Object.entries(PLANS).map(([k, p]) => [k, fn(p)])) }));

export const POLICIES = [
  "Validity: Monthly = 30 days, Quarterly = 90 days, Yearly = 365 days.",
  "Upgrade: move to a higher plan any time. It starts immediately and the unused value of your current plan is deducted from the price.",
  "Downgrade: a lower plan starts after your current plan ends. No refund for the current period.",
  "Renewal: plans do not renew automatically. Renew before expiry and the new period is added after your current expiry date.",
  "Cancel: your plan stays active until its expiry date, then you return to Free. No refund. Your videos, history and data are kept.",
  "Payments use Razorpay test mode, so no real money is charged.",
];
