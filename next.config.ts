import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // E2E runs its own server in a separate build dir so it never collides with a running `next dev`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'hnilewbvepntaraptxkn.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;
