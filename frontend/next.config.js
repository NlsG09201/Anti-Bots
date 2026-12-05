/** @type {import('next').NextConfig} */
const isVercel = process.env.VERCEL === "1";
const publicApi = process.env.NEXT_PUBLIC_API_URL || "";
const vercelApiDefault = "https://anti-bots-api.vercel.app";
const configuredApi =
  process.env.API_PROXY_TARGET ||
  (publicApi && !publicApi.includes("localhost") && !publicApi.includes("127.0.0.1")
    ? publicApi
    : "") ||
  (isVercel ? vercelApiDefault : "http://localhost:8000");
const apiTarget = configuredApi.replace(/\/+$/, "");

if (isVercel) {
  console.log("[next.config] API proxy ->", apiTarget);
  if (!process.env.API_PROXY_TARGET && !publicApi) {
    console.warn(
      "[next.config] API_PROXY_TARGET/NEXT_PUBLIC_API_URL not defined; using",
      vercelApiDefault,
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
