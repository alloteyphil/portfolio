// Only this account's images may go through the image optimizer; res.cloudinary.com serves every account.
const cloudName = process.env.CLOUDINARY_CLOUD_NAME;

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: cloudName
      ? [
          {
            protocol: "https",
            hostname: "res.cloudinary.com",
            pathname: `/${cloudName}/image/upload/**`
          }
        ]
      : []
  },
  experimental: {
    optimizePackageImports: ["lucide-react"]
  },
  skipTrailingSlashRedirect: true
};

export default nextConfig;
