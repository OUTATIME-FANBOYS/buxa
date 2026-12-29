import { withPayload } from '@payloadcms/next/withPayload';
import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const nextConfig: NextConfig = {
  // Stops `next dev` writing an AGENTS.md into this folder.
  agentRules: false,
  // The repo root has its own lockfile. This app is separate, so Next must not treat the root as the workspace.
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
};

export default withPayload(nextConfig, { devBundleServerPackages: false });
