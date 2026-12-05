/** @type {import('next').NextConfig} */
const isVercel = process.env.VERCEL === "1";
const publicApi = process.env.NEXT_PUBLIC_API_URL || "";
const vercelApiDefault = "https://anti-bots-api.vercel.app";

const isUsableApiTarget = (value) =>
  Boolean(
    value &&
      !value.includes("localhost") &&
      !value.includes("127.0.0.1") &&
      !value.includes(".onrender.com"),
  );

const configuredApi = [
  process.env.API_PROXY_TARGET,
  publicApi,
].find(isUsableApiTarget);

const apiTarget = (configuredApi || (isVercel ? vercelApiDefault : "http://localhost:8000"))
  .replace(/\/+$/, "");

if (isVercel) {
  console.log("[next.config] API proxy ->", apiTarget);
  if (!configuredApi) {
    console.warn(
      "[next.config] No usable API proxy target configured; using",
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
