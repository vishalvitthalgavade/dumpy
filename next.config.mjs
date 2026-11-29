/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  experimental: {
    staleTimes: {
      dynamic: 20,
      static: 180
    },
    serverActions: {
      bodySizeLimit: "12mb"
    }
  }
};

export default nextConfig;
