/** @type {import('next').NextConfig} */
const isVercel = process.env.VERCEL === "1";
const publicApi = process.env.NEXT_PUBLIC_API_URL || "";
// Current Render service URL. Override with API_PROXY_TARGET in Vercel if the
// Render service is renamed or a custom domain is configured.
const renderDefault = "https://anti-bots-wb2d.onrender.com";

const apiTarget = (
  process.env.API_PROXY_TARGET ||
  (publicApi && !/localhost|127\\.0\\.1/i.test(publicApi) ? publicApi : "") ||
  (isVercel ? renderDefault : "http://localhost:8000")
).replace(/\\/$/, "");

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
