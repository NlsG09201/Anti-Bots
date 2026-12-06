/** @type {import('next').NextConfig} */
const isVercel = process.env.VERCEL === "1";
const publicApi = process.env.NEXT_PUBLIC_API_URL || "";
const renderDefault = "https://anti-bots-wb2d.onrender.com";

const publicApiIsLocal =
  publicApi.includes("localhost") || publicApi.includes("127.0.0.1");
const apiTarget = (
  process.env.API_PROXY_TARGET ||
  (publicApi && !publicApiIsLocal ? publicApi : "") ||
  (isVercel ? renderDefault : "http://localhost:8000")
).replace(/\/$/, "");

if (isVercel) {
  console.log("[next.config] API proxy ->", apiTarget);
  if (!process.env.API_PROXY_TARGET) {
    console.warn(
      "[next.config] API_PROXY_TARGET no definida; usando",
      renderDefault,
      "- configura API_PROXY_TARGET en Vercel y redeploy.",
    );
  }
}

const nextConfig = {
  output: "standalone",
  experimental: {
    agentUpgrade: "security",
  },
  ...(process.env.VERCEL_DEPLOYMENT_ID
    ? { deploymentId: process.env.VERCEL_DEPLOYMENT_ID }
    : {}),
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiTarget}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
